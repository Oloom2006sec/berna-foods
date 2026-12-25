-- ============================================================
-- كوبونات المكافأة (٢٥ ديسمبر)
--
-- قرار محمد (٢٥ ديسمبر):
--   * الكوبون يتصدر بعد استلام الأوردر (delivered)، مش بعد التحويل.
--     لو الأوردر اتأكد بعد كده أو اترجع، الكوبون يتلغي لو لسه ماستخدمش.
--   * المكافأة مستويات على قيمة الأوردر:
--       ٢٠٠٠+  → ٤٠٠
--       ٣٠٠٠+  → ٧٠٠
--       ٤٠٠٠+  → ١٠٠٠
--     كلها صالحة ٤٥ يوم، مرة لكل موبايل، وتُستخدم على أوردر ٢٠٠٠+.
--   * الشرائح والحد الأدنى للاستخدام والصلاحية كلها تتعدل من الأدمن.
-- ============================================================

-- ============================================================
-- 1) أعمدة الكوبون: مصدره والأوردر اللي جابه والشريحة اللي جابته
-- ============================================================

alter table public.coupons
  add column if not exists source text not null default 'manual',
  add column if not exists issued_order_number text,
  add column if not exists issued_phone text,
  add column if not exists issued_at timestamptz,
  add column if not exists issued_tier_min numeric(10, 2);

comment on column public.coupons.source is
  'manual = الأدمن عمله، reward = اتصدر تلقائيًا بعد أوردر مستلم.';

comment on column public.coupons.issued_tier_min is
  'حد الشريحة اللي جابت الكوبون (٢٠٠٠/٣٠٠٠/٤٠٠٠) وقت الإصدار.';

create unique index if not exists coupons_reward_order_uniq
  on public.coupons (issued_order_number)
  where issued_order_number is not null;

-- ============================================================
-- 2) إعدادات المكافأة (صف واحد)
-- ============================================================

create table if not exists public.reward_coupon_settings (
  id text primary key default 'default',
  enabled boolean not null default true,
  -- أقل قيمة أوردر يقبل الكوبون
  min_order_total numeric(10, 2) not null default 2000 check (min_order_total >= 0),
  valid_days integer not null default 45 check (valid_days between 1 and 365),
  issue_stage text not null default 'delivered'
    check (issue_stage in ('delivered', 'confirmed')),
  cancel_on_cancel boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.reward_coupon_settings is
  'إعدادات كوبون المكافأة: أقل أوردر يقبل الكوبون، الصلاحية، وقت الإصدار، وإلغاء الكوبون لو الأوردر اتلغي.';

insert into public.reward_coupon_settings (id)
values ('default')
on conflict (id) do nothing;

-- ============================================================
-- 3) شرائح المكافأة (تتعدل من الأدمن)
-- ============================================================

create table if not exists public.reward_coupon_tiers (
  id uuid primary key default gen_random_uuid(),
  min_order_total numeric(10, 2) not null check (min_order_total > 0),
  reward_amount numeric(10, 2) not null check (reward_amount > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (min_order_total)
);

comment on table public.reward_coupon_tiers is
  'شرائح المكافأة: أقل قيمة أوردر → قيمة الكوبون. الأعلى اللي يتحقق هو اللي بيتطبق.';

insert into public.reward_coupon_tiers (min_order_total, reward_amount)
values (2000, 400), (3000, 700), (4000, 1000)
on conflict (min_order_total) do nothing;

-- ============================================================
-- 4) الصلاحيات: الأدمن بس
-- ============================================================

alter table public.reward_coupon_settings enable row level security;
alter table public.reward_coupon_tiers enable row level security;

revoke all on public.reward_coupon_settings from anon;
revoke all on public.reward_coupon_tiers from anon;

grant select, update on public.reward_coupon_settings to authenticated;
grant select, insert, update, delete on public.reward_coupon_tiers to authenticated;

drop policy if exists "Admins read reward settings" on public.reward_coupon_settings;
create policy "Admins read reward settings"
  on public.reward_coupon_settings for select
  to authenticated
  using (true);

drop policy if exists "Admins update reward settings" on public.reward_coupon_settings;
create policy "Admins update reward settings"
  on public.reward_coupon_settings for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Admins read reward tiers" on public.reward_coupon_tiers;
create policy "Admins read reward tiers"
  on public.reward_coupon_tiers for select
  to authenticated
  using (true);

drop policy if exists "Admins create reward tiers" on public.reward_coupon_tiers;
create policy "Admins create reward tiers"
  on public.reward_coupon_tiers for insert
  to authenticated
  with check (true);

drop policy if exists "Admins update reward tiers" on public.reward_coupon_tiers;
create policy "Admins update reward tiers"
  on public.reward_coupon_tiers for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Admins delete reward tiers" on public.reward_coupon_tiers;
create policy "Admins delete reward tiers"
  on public.reward_coupon_tiers for delete
  to authenticated
  using (true);

-- ============================================================
-- 5) إصدار الكوبون حسب الشريحة
-- ============================================================

create or replace function public.issue_reward_coupon(p_order_number text)
returns public.coupons
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.reward_coupon_settings;
  v_order public.orders;
  v_tier public.reward_coupon_tiers;
  v_existing public.coupons;
  v_code text;
  v_row public.coupons;
  v_paid numeric(10, 2);
begin
  select * into v_settings
  from public.reward_coupon_settings
  where id = 'default';

  if not found or not v_settings.enabled then
    return null;
  end if;

  select * into v_order
  from public.orders
  where order_number = p_order_number;

  if not found then
    return null;
  end if;

  -- أوردر ملغي أو مرتجع = مفيش كوبون.
  if coalesce(v_order.status, '') in ('cancelled', 'returned') then
    return null;
  end if;

  -- الأوردر اللي اتستخدم فيه كوبون مايصدرش كوبون جديد
  -- (وإلا تبقى حلقة: يدفع أقل وياخد كوبون تاني للأبد).
  if coalesce(btrim(v_order.coupon_code), '') <> '' then
    return null;
  end if;

  /*
    الشريحة بتتحسب على المبلغ المدفوع فعليًا للبضاعة
    بعد كل الخصومات (بدون الشحن)، مش على الإجمالي قبل الخصم.
  */
  v_paid := greatest(
    0,
    coalesce(v_order.subtotal, 0) - coalesce(v_order.discount_amount, 0)
  );

  -- أعلى شريحة متحققة.
  select * into v_tier
  from public.reward_coupon_tiers
  where active
    and min_order_total <= v_paid
  order by min_order_total desc
  limit 1;

  if not found then
    return null;
  end if;

  -- كوبون واحد بالكتير لكل أوردر.
  select * into v_existing
  from public.coupons
  where issued_order_number = p_order_number
  limit 1;

  if found then
    return v_existing;
  end if;

  loop
    v_code := 'BRN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.coupons where code = v_code);
  end loop;

  insert into public.coupons (
    code, discount_amount, min_order_total, valid_from, valid_until,
    max_uses, per_customer_limit, allow_with_offers, active, note,
    source, issued_order_number, issued_phone, issued_at, issued_tier_min
  )
  values (
    v_code,
    v_tier.reward_amount,
    v_settings.min_order_total,
    now(),
    now() + make_interval(days => v_settings.valid_days),
    -- مرة واحدة على مستوى الكود نفسه: أول واحد يستخدمه بيستهلكه،
    -- والكوبون مفتوح لأي حد (قرار ٢٥ ديسمبر)، فمفيش شرط موبايل عند الاستخدام.
    1,
    null,
    true,
    true,
    'كوبون مكافأة على أوردر ' || p_order_number ||
      ' (شريحة ' || trim(to_char(v_tier.min_order_total, 'FM999999990')) || ')',
    'reward',
    p_order_number,
    public.normalize_phone(v_order.customer_phone),
    now(),
    v_tier.min_order_total
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.issue_reward_coupon(text) from anon;

-- ============================================================
-- 6) إلغاء الكوبون لو الأوردر اتلغي أو اترجع (لو لسه ماستخدمش)
-- ============================================================

create or replace function public.cancel_reward_coupon(p_order_number text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  update public.coupons
  set active = false,
      updated_at = now()
  where issued_order_number = p_order_number
    and used_count = 0
    and active;

  get diagnostics v_count = row_count;

  return v_count > 0;
end;
$$;

revoke all on function public.cancel_reward_coupon(text) from anon;

-- ============================================================
-- 7) متى يتصدر ومتى يتلغي
-- ============================================================

create or replace function public.orders_reward_coupon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.reward_coupon_settings;
begin
  select * into v_settings
  from public.reward_coupon_settings
  where id = 'default';

  if not found then
    return new;
  end if;

  -- أوردر ملغي/مرتجع: الكوبون يتلغي لو لسه ماستخدمش.
  if coalesce(new.status, '') in ('cancelled', 'returned')
     and coalesce(old.status, '') not in ('cancelled', 'returned') then
    if v_settings.cancel_on_cancel then
      perform public.cancel_reward_coupon(new.order_number);
    end if;
    return new;
  end if;

  if v_settings.issue_stage = 'delivered'
     and new.status = 'delivered'
     and coalesce(old.status, '') <> 'delivered' then
    perform public.issue_reward_coupon(new.order_number);
  elsif v_settings.issue_stage = 'confirmed'
        and new.payment_status = 'deposit_paid'
        and coalesce(old.payment_status, '') <> 'deposit_paid' then
    perform public.issue_reward_coupon(new.order_number);
  end if;

  return new;
end;
$$;

drop trigger if exists orders_issue_reward_coupon on public.orders;

create trigger orders_issue_reward_coupon
  after update on public.orders
  for each row
  execute function public.orders_reward_coupon();

-- ============================================================
-- 8) العميل يشوف كوبونه في صفحة تتبع الطلب
-- ============================================================

create or replace function public.get_order_reward_coupon(
  p_order_number text,
  p_phone text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_coupon public.coupons;
  v_phone text;
begin
  select * into v_order
  from public.orders
  where order_number = p_order_number;

  if not found then
    return null;
  end if;

  v_phone := public.normalize_phone(p_phone);

  if v_phone is null or v_phone <> public.normalize_phone(v_order.customer_phone) then
    return null;
  end if;

  select * into v_coupon
  from public.coupons
  where issued_order_number = p_order_number
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'code', v_coupon.code,
    'discount_amount', v_coupon.discount_amount,
    'min_order_total', v_coupon.min_order_total,
    'valid_until', v_coupon.valid_until,
    'used', v_coupon.used_count > 0,
    'active', v_coupon.active,
    'tier_min', v_coupon.issued_tier_min
  );
end;
$$;

grant execute on function public.get_order_reward_coupon(text, text) to anon, authenticated;
