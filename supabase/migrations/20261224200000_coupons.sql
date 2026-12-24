-- Discount coupons.
--
-- Rules Mohamed set (Dec 24, 2026):
--   * fixed amount off, minimum order value
--   * expires after N days (45 by default)
--   * one use per customer (per mobile number)
--   * stacks on top of the automatic product offers (Dec 24 decision);
--     the switch exists only if a future coupon must not stack
--   * one code or many, each with a total usage cap the admin sets
--
-- Depends on public.normalize_phone() from 20261224190000_secure_order_tracking.sql.

-- ============================================================
-- 1) Tables
-- ============================================================

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_amount numeric(10, 2) not null check (discount_amount > 0),
  min_order_total numeric(10, 2) not null default 0 check (min_order_total >= 0),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0,
  per_customer_limit integer not null default 1,
  -- القرار (٢٤ ديسمبر): الكوبون بيتخصم فوق عروض المنتجات، فده مفعّل افتراضيًا.
  allow_with_offers boolean not null default true,
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.coupons is
  'أكواد خصم على الموقع. القراءة والكتابة للأدمن المسجل دخول بس — ممنوع تتحط في store_settings لأن ده مقروء للعامة.';

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  coupon_code text not null,
  order_number text not null,
  phone text not null,
  amount numeric(10, 2) not null,
  created_at timestamptz not null default now(),
  unique (coupon_id, order_number)
);

create index if not exists coupon_redemptions_coupon_phone_idx
  on public.coupon_redemptions (coupon_id, phone);

-- ============================================================
-- 2) Orders: the coupon the customer used and what it took off
-- ============================================================

alter table public.orders
  add column if not exists coupon_code text;

alter table public.orders
  add column if not exists discount_amount numeric(10, 2) not null default 0;

-- ============================================================
-- 3) Read-only check used by the checkout page
--    Returns {ok, discount, message}; never raises, so the page can
--    show the reason as text.
-- ============================================================

create or replace function public.check_coupon(
  p_code text,
  p_phone text,
  p_subtotal numeric,
  p_offer_discount numeric
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_phone text := public.normalize_phone(p_phone);
  v_coupon public.coupons;
  v_used integer := 0;
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'discount', 0, 'message', 'اكتب كود الخصم.');
  end if;

  if v_phone is null or length(v_phone) < 9 then
    return jsonb_build_object('ok', false, 'discount', 0, 'message', 'اكتب رقم الموبايل الأول، الكوبون مربوط بيه.');
  end if;

  select * into v_coupon from public.coupons where code = v_code;

  if not found or not v_coupon.active then
    return jsonb_build_object('ok', false, 'discount', 0, 'message', 'الكود غير صحيح.');
  end if;

  if v_coupon.valid_from is not null and now() < v_coupon.valid_from then
    return jsonb_build_object('ok', false, 'discount', 0, 'message', 'الكود لسه مش شغال.');
  end if;

  if v_coupon.valid_until is not null and now() > v_coupon.valid_until then
    return jsonb_build_object('ok', false, 'discount', 0, 'message', 'صلاحية الكود انتهت.');
  end if;

  if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
    return jsonb_build_object('ok', false, 'discount', 0, 'message', 'الكود خلص عدد مرات استخدامه.');
  end if;

  if coalesce(p_subtotal, 0) < v_coupon.min_order_total then
    return jsonb_build_object(
      'ok', false,
      'discount', 0,
      'message', 'الكود بيتفعّل على طلبات من ' || trim(to_char(v_coupon.min_order_total, 'FM999999990.00')) || ' ج.م أو أكتر.'
    );
  end if;

  if not v_coupon.allow_with_offers and coalesce(p_offer_discount, 0) > 0.005 then
    return jsonb_build_object(
      'ok', false,
      'discount', 0,
      'message', 'الكود مش بيتجمع مع عروض أو خصومات تانية. اطلب من غير عروض لو عايز تستخدمه.'
    );
  end if;

  if v_coupon.per_customer_limit is not null then
    select count(*) into v_used
    from public.coupon_redemptions
    where coupon_id = v_coupon.id
      and phone = v_phone;

    if v_used >= v_coupon.per_customer_limit then
      return jsonb_build_object('ok', false, 'discount', 0, 'message', 'الكود ده اتستخدم قبل كده على الرقم ده.');
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'discount', least(v_coupon.discount_amount, coalesce(p_subtotal, 0)),
    'message', ''
  );
end;
$$;

revoke all on function public.check_coupon(text, text, numeric, numeric) from public;
grant execute on function public.check_coupon(text, text, numeric, numeric) to anon, authenticated;

-- ============================================================
-- 4) Enforcement on insert
--    The order is written by the browser, so the rules are applied
--    here: amount, expiry, cap, once-per-customer and no stacking.
--    The discount is recalculated, so a tampered client cannot pick
--    its own amount.
-- ============================================================

create or replace function public.apply_order_coupon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coupon public.coupons;
  v_phone text;
  v_offer numeric := 0;
  v_used integer := 0;
begin
  new.discount_amount := coalesce(new.discount_amount, 0);

  if new.coupon_code is null or btrim(new.coupon_code) = '' then
    new.coupon_code := null;
    return new;
  end if;

  new.coupon_code := upper(btrim(new.coupon_code));

  select * into v_coupon
  from public.coupons
  where code = new.coupon_code
  for update;

  if not found then
    raise exception 'الكود غير صحيح.';
  end if;

  if not v_coupon.active then
    raise exception 'الكود مش شغال.';
  end if;

  if v_coupon.valid_from is not null and now() < v_coupon.valid_from then
    raise exception 'الكود لسه مش شغال.';
  end if;

  if v_coupon.valid_until is not null and now() > v_coupon.valid_until then
    raise exception 'صلاحية الكود انتهت.';
  end if;

  if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
    raise exception 'الكود خلص عدد مرات استخدامه.';
  end if;

  if coalesce(new.subtotal, 0) < v_coupon.min_order_total then
    raise exception 'الكود بيتفعّل على طلبات من % ج.م أو أكتر.',
      trim(to_char(v_coupon.min_order_total, 'FM999999990.00'));
  end if;

  if not v_coupon.allow_with_offers then
    select coalesce(sum(
      greatest(
        0,
        coalesce((item ->> 'originalPrice')::numeric, coalesce((item ->> 'price')::numeric, 0))
          - coalesce((item ->> 'price')::numeric, 0)
      ) * coalesce((item ->> 'quantity')::numeric, 1)
      + coalesce((item ->> 'giftQuantity')::numeric, 0)
        * coalesce((item ->> 'originalPrice')::numeric, coalesce((item ->> 'price')::numeric, 0))
    ), 0)
    into v_offer
    from jsonb_array_elements(
      case
        when jsonb_typeof(new.items) = 'array' then new.items
        else '[]'::jsonb
      end
    ) as item;

    if v_offer > 0.005 then
      raise exception 'الكود مش بيتجمع مع عروض أو خصومات تانية.';
    end if;
  end if;

  v_phone := public.normalize_phone(new.customer_phone);

  if v_phone is null or length(v_phone) < 9 then
    v_phone := public.normalize_phone(new.customer_whatsapp_phone);
  end if;

  if v_coupon.per_customer_limit is not null then
    select count(*) into v_used
    from public.coupon_redemptions
    where coupon_id = v_coupon.id
      and phone = v_phone;

    if v_used >= v_coupon.per_customer_limit then
      raise exception 'الكود ده اتستخدم قبل كده على الرقم ده.';
    end if;
  end if;

  new.discount_amount := least(v_coupon.discount_amount, coalesce(new.subtotal, 0));
  new.total := round(
    greatest(
      0,
      coalesce(new.subtotal, 0) + coalesce(new.shipping, 0) - new.discount_amount
    ),
    2
  );
  new.deposit_amount := round(new.total * 0.5, 2);
  new.remaining_amount := round(new.total - new.deposit_amount, 2);

  update public.coupons
  set used_count = used_count + 1,
      updated_at = now()
  where id = v_coupon.id;

  insert into public.coupon_redemptions (
    coupon_id, coupon_code, order_number, phone, amount
  )
  values (
    v_coupon.id, v_coupon.code, new.order_number, v_phone, new.discount_amount
  )
  on conflict (coupon_id, order_number) do nothing;

  return new;
end;
$$;

drop trigger if exists orders_apply_coupon on public.orders;

create trigger orders_apply_coupon
  before insert on public.orders
  for each row
  execute function public.apply_order_coupon();

-- ============================================================
-- 5) Access: admins only. Coupon codes must never be public.
-- ============================================================

alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;

revoke all on public.coupons from anon;
revoke all on public.coupon_redemptions from anon;

grant select, insert, update on public.coupons to authenticated;
grant select on public.coupon_redemptions to authenticated;

drop policy if exists "Admins read coupons" on public.coupons;
create policy "Admins read coupons"
  on public.coupons for select
  to authenticated
  using (true);

drop policy if exists "Admins create coupons" on public.coupons;
create policy "Admins create coupons"
  on public.coupons for insert
  to authenticated
  with check (true);

drop policy if exists "Admins update coupons" on public.coupons;
create policy "Admins update coupons"
  on public.coupons for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Admins read redemptions" on public.coupon_redemptions;
create policy "Admins read redemptions"
  on public.coupon_redemptions for select
  to authenticated
  using (true);
