-- ============================================================
-- كوبونات المكافأة (٢٥ ديسمبر)
--
-- محمد رفض الخصم الفوري. المطلوب: العميل يشتري بأوردر مؤهل
-- (٣٠٠٠ افتراضيًا) فيتصدر له كوبون ١٠٠٠ صالح ٤٥ يوم، يستخدمه
-- في أوردر تاني، مرة واحدة.
--
-- وقت الإصدار (تأكيد الأوردر ولا التسليم) والحد الأدنى للاستخدام
-- إعدادات في الداتابيز، تتغير من الأدمن من غير نشر.
-- ============================================================

-- ============================================================
-- 1) أعمدة الكوبون: مصدره والأوردر اللي جابه
-- ============================================================

alter table public.coupons
  add column if not exists source text not null default 'manual',
  add column if not exists issued_order_number text,
  add column if not exists issued_phone text,
  add column if not exists issued_at timestamptz;

comment on column public.coupons.source is
  'manual = الأدمن عمله، reward = اتصدر تلقائيًا بعد أوردر مؤهل.';

-- كوبون واحد بالكتير لكل أوردر
create unique index if not exists coupons_reward_order_uniq
  on public.coupons (issued_order_number)
  where issued_order_number is not null;

-- ============================================================
-- 2) إعدادات المكافأة (صف واحد، بيتعدل من الأدمن)
-- ============================================================

create table if not exists public.reward_coupon_settings (
  id text primary key default 'default',
  enabled boolean not null default true,
  reward_amount numeric(10, 2) not null default 1000 check (reward_amount > 0),
  qualifying_total numeric(10, 2) not null default 3000 check (qualifying_total >= 0),
  min_order_total numeric(10, 2) not null default 1500 check (min_order_total >= 0),
  valid_days integer not null default 45 check (valid_days between 1 and 365),
  issue_stage text not null default 'confirmed'
    check (issue_stage in ('confirmed', 'delivered')),
  updated_at timestamptz not null default now()
);

comment on table public.reward_coupon_settings is
  'إعدادات كوبون المكافأة. qualifying_total = أقل قيمة أوردر يكافئ، min_order_total = أقل قيمة أوردر يقبل الكوبون.';

insert into public.reward_coupon_settings (id)
values ('default')
on conflict (id) do nothing;

alter table public.reward_coupon_settings enable row level security;
revoke all on public.reward_coupon_settings from anon;
grant select, update on public.reward_coupon_settings to authenticated;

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

-- ============================================================
-- 3) إصدار الكوبون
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
  v_existing public.coupons;
  v_code text;
  v_row public.coupons;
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

  if coalesce(v_order.status, '') = 'cancelled' then
    return null;
  end if;

  if coalesce(v_order.total, 0) < v_settings.qualifying_total then
    return null;
  end if;

  -- الأوردر له كوبون بالفعل؟ رجّعه بدل ما تعمل واحد تاني.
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
    source, issued_order_number, issued_phone, issued_at
  )
  values (
    v_code,
    v_settings.reward_amount,
    v_settings.min_order_total,
    now(),
    now() + make_interval(days => v_settings.valid_days),
    -- مفيش حد كلي: الكوبون مربوط بموبايل واحد ومرة واحدة له،
    -- فالرسالة اللي تظهر له "اتستخدم قبل كده" أوضح من "خلص عدده".
    null,
    1,
    true,
    true,
    'كوبون مكافأة على أوردر ' || p_order_number,
    'reward',
    p_order_number,
    public.normalize_phone(v_order.customer_phone),
    now()
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.issue_reward_coupon(text) from anon;

-- ============================================================
-- 4) متى يتصدر: على تأكيد الأوردر أو على التسليم (من الإعدادات)
-- ============================================================

create or replace function public.orders_reward_coupon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage text;
begin
  select issue_stage into v_stage
  from public.reward_coupon_settings
  where id = 'default';

  if v_stage is null then
    return new;
  end if;

  if v_stage = 'confirmed'
     and new.payment_status = 'deposit_paid'
     and coalesce(old.payment_status, '') <> 'deposit_paid' then
    perform public.issue_reward_coupon(new.order_number);
  elsif v_stage = 'delivered'
        and new.status = 'delivered'
        and coalesce(old.status, '') <> 'delivered' then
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
-- 5) العميل يشوف كوبونه في صفحة تتبع الطلب (برقم الأوردر + الموبايل)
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
    'active', v_coupon.active
  );
end;
$$;

grant execute on function public.get_order_reward_coupon(text, text) to anon, authenticated;
