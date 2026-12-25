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

/*
  ==========================================
  كوبونات المكافأة (بعد الشراء)
  ==========================================

  الإصدار نفسه بيحصل في قاعدة البيانات
  (trigger orders_issue_reward_coupon)،
  والواجهة بتقرأ الإعدادات والنتيجة بس.
*/

export async function getRewardSettings() {
  const { data, error } = await supabase
    .from("reward_coupon_settings")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  if (error) {
    console.error("Get reward settings error:", error);

    throw new Error(
      error.message || "تعذر تحميل إعدادات كوبون المكافأة."
    );
  }

  return data || null;
}

export async function saveRewardSettings(patch) {
  const payload = {
    enabled: Boolean(patch.enabled),
    min_order_total: Number(patch.min_order_total || 0),
    valid_days: Number(patch.valid_days || 0),
    issue_stage: patch.issue_stage === "confirmed" ? "confirmed" : "delivered",
    cancel_on_cancel: patch.cancel_on_cancel !== false,
    updated_at: new Date().toISOString(),
  };

  if (!Number.isFinite(payload.min_order_total) || payload.min_order_total < 0) {
    throw new Error("الحد الأدنى لاستخدام الكوبون غير صالح.");
  }

  if (!Number.isFinite(payload.valid_days) || payload.valid_days <= 0) {
    throw new Error("صلاحية الكوبون لازم تكون أكبر من صفر يوم.");
  }

  const { data, error } = await supabase
    .from("reward_coupon_settings")
    .update(payload)
    .eq("id", "default")
    .select()
    .single();

  if (error) {
    console.error("Save reward settings error:", error);

    throw new Error(
      error.message || "تعذر حفظ إعدادات كوبون المكافأة."
    );
  }

  return data;
}

export async function listRewardCoupons(limit = 100) {
  const { data, error } = await supabase
    .from("coupons")
    .select("*")
    .eq("source", "reward")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("List reward coupons error:", error);

    throw new Error(
      error.message || "تعذر تحميل كوبونات المكافأة."
    );
  }

  return data || [];
}

/*
  الأدمن: كوبون المكافأة بتاع أوردر معين
  (بيستخدم في رسالة الواتساب بعد التأكيد)
*/

export async function getRewardCouponForOrder(orderNumber) {
  if (!orderNumber) {
    return null;
  }

  const { data, error } = await supabase
    .from("coupons")
    .select("*")
    .eq("issued_order_number", orderNumber)
    .maybeSingle();

  if (error) {
    console.error("Get reward coupon for order error:", error);

    return null;
  }

  return data || null;
}

/*
  العميل: كوبون المكافأة من صفحة تتبع الطلب
  (محتاج رقم الأوردر + الموبايل)
*/

export async function getOrderRewardCoupon(orderNumber, phone) {
  if (!orderNumber || !phone) {
    return null;
  }

  const { data, error } = await supabase.rpc("get_order_reward_coupon", {
    p_order_number: orderNumber,
    p_phone: normalizePhoneInput(phone),
  });

  if (error) {
    console.error("Get order reward coupon error:", error);

    return null;
  }

  return data || null;
}

/*
  ==========================================
  شرائح المكافأة: أقل أوردر → قيمة الكوبون
  ==========================================
*/

export async function listRewardTiers() {
  const { data, error } = await supabase
    .from("reward_coupon_tiers")
    .select("*")
    .order("min_order_total", { ascending: true });

  if (error) {
    console.error("List reward tiers error:", error);

    throw new Error(
      error.message || "تعذر تحميل شرائح المكافأة."
    );
  }

  return data || [];
}

function validateTier(minOrderTotal, rewardAmount) {
  const minimum = Number(minOrderTotal || 0);
  const amount = Number(rewardAmount || 0);

  if (!Number.isFinite(minimum) || minimum <= 0) {
    throw new Error("حد الشريحة لازم يكون أكبر من صفر.");
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("قيمة الكوبون لازم تكون أكبر من صفر.");
  }

  if (amount >= minimum) {
    throw new Error("قيمة الكوبون لازم تكون أقل من حد الشريحة.");
  }

  return { minimum, amount };
}

export async function createRewardTier({ minOrderTotal, rewardAmount }) {
  const { minimum, amount } = validateTier(minOrderTotal, rewardAmount);

  const { data, error } = await supabase
    .from("reward_coupon_tiers")
    .insert({
      min_order_total: minimum,
      reward_amount: amount,
      active: true,
    })
    .select()
    .single();

  if (error) {
    console.error("Create reward tier error:", error);

    if (error.code === "23505") {
      throw new Error("فيه شريحة بنفس الحد ده بالفعل.");
    }

    throw new Error(error.message || "تعذر إضافة الشريحة.");
  }

  return data;
}

export async function updateRewardTier(id, patch) {
  const payload = {
    updated_at: new Date().toISOString(),
  };

  if (patch.minOrderTotal !== undefined || patch.rewardAmount !== undefined) {
    const { minimum, amount } = validateTier(
      patch.minOrderTotal,
      patch.rewardAmount
    );

    payload.min_order_total = minimum;
    payload.reward_amount = amount;
  }

  if (patch.active !== undefined) {
    payload.active = Boolean(patch.active);
  }

  const { data, error } = await supabase
    .from("reward_coupon_tiers")
    .update(payload)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    console.error("Update reward tier error:", error);

    if (error.code === "23505") {
      throw new Error("فيه شريحة بنفس الحد ده بالفعل.");
    }

    throw new Error(error.message || "تعذر تحديث الشريحة.");
  }

  return data;
}

export async function deleteRewardTier(id) {
  const { error } = await supabase
    .from("reward_coupon_tiers")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Delete reward tier error:", error);

    throw new Error(error.message || "تعذر حذف الشريحة.");
  }
}
