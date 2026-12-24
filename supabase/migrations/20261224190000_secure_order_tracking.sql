-- Secure order tracking: an order opens only with the order number
-- AND the mobile number registered on that order.
--
-- Additive migration. It creates a NEW two-argument RPC and leaves the
-- legacy one-argument version working, so the live site keeps tracking
-- orders until the new front end is deployed. Run
-- 20261224190100_drop_legacy_order_tracking.sql only after that deploy.

-- ============================================================
-- 1) Shipment code on every order
-- ============================================================

alter table public.orders
  add column if not exists shipment_code text;

-- Existing orders get a code immediately, so tracking never shows an
-- empty shipment code for an order placed before this change.
update public.orders
set shipment_code =
  'SH-' || upper(substr(md5(gen_random_uuid()::text), 1, 8))
where shipment_code is null
   or btrim(shipment_code) = '';

alter table public.orders
  alter column shipment_code
  set default 'SH-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));

comment on column public.orders.shipment_code is
  'كود الشحنة اللي بيظهر للعميل بعد التحقق من رقم الطلب ورقم الموبايل. الأدمن يقدر يستبدله برقم بوليصة الشحن.';

-- ============================================================
-- 2) Phone normalisation
--    digits only, last 9 digits:
--    01006100431 / +201006100431 / 1006100431 -> 006100431
-- ============================================================

create or replace function public.normalize_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 9);
$$;

revoke all on function public.normalize_phone(text) from public;

-- ============================================================
-- 3) Tracking RPC: order number + registered mobile
--    Returns NULL for a wrong phone and for a missing order alike,
--    so the response never says whether an order number exists.
-- ============================================================

create or replace function public.get_order_tracking(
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
  v_phone text := public.normalize_phone(p_phone);
begin
  if p_order_number is null or btrim(p_order_number) = '' then
    return null;
  end if;

  -- Egyptian mobiles: 9 digits after the leading zero. Anything shorter
  -- can never match, and never falls through to a partial comparison.
  if v_phone is null or length(v_phone) < 9 then
    return null;
  end if;

  select * into v_order
  from public.orders
  where order_number = upper(btrim(p_order_number))
    and deleted_at is null
  limit 1;

  if not found then
    return null;
  end if;

  if v_phone <> public.normalize_phone(v_order.customer_phone)
     and v_phone <> public.normalize_phone(v_order.customer_phone_secondary)
     and v_phone <> public.normalize_phone(v_order.customer_whatsapp_phone) then
    return null;
  end if;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'status', v_order.status,
    'shipment_code', coalesce(v_order.shipment_code, ''),
    'items', v_order.items,
    'subtotal', v_order.subtotal,
    'shipping', v_order.shipping,
    'total', v_order.total,
    'deposit_amount', v_order.deposit_amount,
    'deposit_paid', v_order.deposit_paid,
    'remaining_amount', v_order.remaining_amount,
    'payment_status', v_order.payment_status,
    'receipt_status', v_order.receipt_status,
    'receipt_uploaded_at', v_order.receipt_uploaded_at,
    'created_at', v_order.created_at
  );
end;
$$;

revoke all on function public.get_order_tracking(text, text) from public;
grant execute on function public.get_order_tracking(text, text) to anon, authenticated;
