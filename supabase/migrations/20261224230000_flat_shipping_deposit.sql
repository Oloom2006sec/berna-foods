-- ============================================================
-- 1) الشحن: ١٠٠ جنيه لكل محافظات مصر، بدون زيادة على الوزن
-- ============================================================

update public.shipping_zones
set shipping_price = 100;

update public.shipping_weight_rules
set shipping_price = 100;

-- ============================================================
-- 2) الجدية = قيمة الشحن (١٠٠ جنيه) والباقي كاش عند الاستلام
--
--    Trigger مستقل بيعمل الحساب بعد trigger الكوبون
--    (الاسم orders_apply_flat_deposit بيشتغل بعد orders_apply_coupon
--     لأن الترتيب أبجدي)، فمش بيتعارض معاه.
-- ============================================================

create or replace function public.apply_flat_deposit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- الشحن ثابت في السيرفر، فمش ممكن عميل معدّل يبعته بصفر.
  new.shipping := 100;

  new.total := round(
    greatest(
      0,
      coalesce(new.subtotal, 0) + 100 - coalesce(new.discount_amount, 0)
    ),
    2
  );

  new.deposit_amount := round(least(100, new.total), 2);
  new.remaining_amount := round(new.total - new.deposit_amount, 2);

  return new;
end;
$$;

drop trigger if exists orders_apply_flat_deposit on public.orders;

create trigger orders_apply_flat_deposit
  before insert on public.orders
  for each row
  execute function public.apply_flat_deposit();
