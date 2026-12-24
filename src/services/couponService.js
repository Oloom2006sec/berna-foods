import { supabase } from "../lib/supabase";
import { normalizePhoneInput } from "./orderService";

/*
  ==========================================
  كوبونات الخصم
  ==========================================

  القواعد نفسها مطبقة في قاعدة البيانات
  (public.check_coupon للتحقق،
   و trigger apply_order_coupon عند حفظ الطلب)،
  فالواجهة هنا بتعرض النتيجة بس.
*/

export function generateCouponCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";

  const random = new Uint8Array(6);
  crypto.getRandomValues(random);

  for (const byte of random) {
    suffix += alphabet[byte % alphabet.length];
  }

  return `BRN-${suffix}`;
}

function normalizeCode(value) {
  return String(value || "").trim().toUpperCase();
}

/*
  ==========================================
  التحقق من كود (قبل إنشاء الطلب)
  ==========================================
*/

export async function checkCoupon({
  code,
  phone,
  subtotal,
  offerDiscount,
}) {
  const normalizedCode = normalizeCode(code);

  if (!normalizedCode) {
    return {
      ok: false,
      discount: 0,
      message: "اكتب كود الخصم.",
    };
  }

  const {
    data,
    error,
  } = await supabase.rpc("check_coupon", {
    p_code: normalizedCode,

    p_phone: normalizePhoneInput(phone),

    p_subtotal: Number(subtotal || 0),

    p_offer_discount: Number(offerDiscount || 0),
  });

  if (error) {
    console.error("Check coupon error:", error);

    throw new Error(
      error.message ||
        "تعذر التحقق من كود الخصم."
    );
  }

  if (!data) {
    return {
      ok: false,
      discount: 0,
      message: "تعذر التحقق من كود الخصم.",
    };
  }

  return {
    ok: Boolean(data.ok),
    discount: Number(data.discount || 0),
    message: data.message || "",
  };
}

/*
  ==========================================
  الأدمن: عرض الكوبونات
  ==========================================
*/

export async function listCoupons() {
  const {
    data,
    error,
  } = await supabase
    .from("coupons")
    .select("*")
    .order("created_at", {
      ascending: false,
    });

  if (error) {
    console.error("List coupons error:", error);

    throw new Error(
      error.message ||
        "تعذر تحميل الكوبونات."
    );
  }

  return data || [];
}

/*
  ==========================================
  الأدمن: إنشاء كوبون
  ==========================================
*/

export async function createCoupon({
  code,
  discountAmount,
  minOrderTotal,
  validDays,
  maxUses,
  note,
  allowWithOffers,
}) {
  const normalizedCode = normalizeCode(code);

  if (!normalizedCode) {
    throw new Error("اكتب كود الكوبون.");
  }

  const amount = Number(discountAmount || 0);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("قيمة الخصم لازم تكون أكبر من صفر.");
  }

  const minimum = Number(minOrderTotal || 0);

  if (!Number.isFinite(minimum) || minimum < 0) {
    throw new Error("الحد الأدنى للطلب غير صالح.");
  }

  const days = Number(validDays || 0);

  if (!Number.isFinite(days) || days <= 0) {
    throw new Error("صلاحية الكوبون لازم تكون أكبر من صفر يوم.");
  }

  const validUntil = new Date(
    Date.now() + days * 86400000
  ).toISOString();

  const cap =
    maxUses === "" || maxUses === null || maxUses === undefined
      ? null
      : Number(maxUses);

  if (cap !== null && (!Number.isFinite(cap) || cap <= 0)) {
    throw new Error("حد الاستخدام لازم يكون رقم أكبر من صفر.");
  }

  const {
    data,
    error,
  } = await supabase
    .from("coupons")
    .insert({
      code: normalizedCode,
      discount_amount: amount,
      min_order_total: minimum,
      valid_until: validUntil,
      max_uses: cap,
      per_customer_limit: 1,
      allow_with_offers: Boolean(allowWithOffers),
      active: true,
      note: String(note || "").trim() || null,
    })
    .select()
    .single();

  if (error) {
    console.error("Create coupon error:", error);

    if (error.code === "23505") {
      throw new Error("الكود ده موجود بالفعل.");
    }

    throw new Error(
      error.message ||
        "تعذر إنشاء الكوبون."
    );
  }

  return data;
}

/*
  ==========================================
  الأدمن: تشغيل/إيقاف الكوبون
  ==========================================
*/

export async function setCouponActive(id, active) {
  const {
    data,
    error,
  } = await supabase
    .from("coupons")
    .update({
      active: Boolean(active),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select()
    .single();

  if (error) {
    console.error("Update coupon error:", error);

    throw new Error(
      error.message ||
        "تعذر تحديث الكوبون."
    );
  }

  return data;
}

/*
  ==========================================
  الأدمن: سجل الاستخدام
  ==========================================
*/

export async function listCouponRedemptions(limit = 100) {
  const {
    data,
    error,
  } = await supabase
    .from("coupon_redemptions")
    .select("*")
    .order("created_at", {
      ascending: false,
    })
    .limit(limit);

  if (error) {
    console.error("List redemptions error:", error);

    throw new Error(
      error.message ||
        "تعذر تحميل سجل استخدام الكوبونات."
    );
  }

  return data || [];
}
