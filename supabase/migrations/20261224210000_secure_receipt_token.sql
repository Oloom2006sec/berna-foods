-- Receipt upload token: require the mobile number registered on the order.
--
-- Before this, get_receipt_upload_token(order_number) returned the receipt
-- token to anyone holding an order number, so a stranger could upload a fake
-- transfer receipt to someone else's order. Same rule as order tracking now:
-- order number + the registered mobile, normalised to the last 9 digits.
--
-- Additive: the legacy one-argument version stays until the new front end is
-- live (see 20261224210100_drop_legacy_receipt_token.sql).

create or replace function public.get_receipt_upload_token(
  p_order_number text,
  p_phone text
)
returns jsonb
language plpgsql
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

  -- نفس شرط النسخة القديمة: التوكن بيطلع بس للطلبات اللي لسه محتاجة إيصال.
  if coalesce(v_order.receipt_status, 'not_uploaded') not in ('not_uploaded', 'rejected') then
    return null;
  end if;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'receipt_token', v_order.receipt_token,
    'receipt_status', v_order.receipt_status
  );
end;
$$;

revoke all on function public.get_receipt_upload_token(text, text) from public;
grant execute on function public.get_receipt_upload_token(text, text) to anon, authenticated;
