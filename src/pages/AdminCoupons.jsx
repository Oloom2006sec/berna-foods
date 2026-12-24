import {
  useEffect,
  useState,
} from "react";

import {
  createCoupon,
  generateCouponCode,
  listCouponRedemptions,
  listCoupons,
  setCouponActive,
} from "../services/couponService";

import "./admin-coupons.css";

const emptyForm = {
  code: "",
  discountAmount: "500",
  minOrderTotal: "3000",
  validDays: "45",
  maxUses: "",
  note: "",
  allowWithOffers: true,
};

export default function AdminCoupons() {
  const [coupons, setCoupons] =
    useState([]);

  const [redemptions, setRedemptions] =
    useState([]);

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  const [form, setForm] =
    useState(emptyForm);

  async function loadAll() {
    try {
      setLoading(true);
      setError("");

      const [rows, uses] =
        await Promise.all([
          listCoupons(),
          listCouponRedemptions(50),
        ]);

      setCoupons(rows);
      setRedemptions(uses);
    } catch (loadError) {
      console.error(
        "Load coupons error:",
        loadError
      );

      setError(
        loadError?.message ||
          "تعذر تحميل الكوبونات."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleCreate(event) {
    event.preventDefault();

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const created =
        await createCoupon({
          code: form.code,
          discountAmount: form.discountAmount,
          minOrderTotal: form.minOrderTotal,
          validDays: form.validDays,
          maxUses: form.maxUses,
          note: form.note,
          allowWithOffers: form.allowWithOffers,
        });

      setNotice(
        `تم إنشاء الكوبون ${created.code}.`
      );

      setForm({
        ...emptyForm,
        code: "",
      });

      await loadAll();
    } catch (createError) {
      console.error(
        "Create coupon error:",
        createError
      );

      setError(
        createError?.message ||
          "تعذر إنشاء الكوبون."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(coupon) {
    setError("");
    setNotice("");

    try {
      await setCouponActive(
        coupon.id,
        !coupon.active
      );

      await loadAll();
    } catch (toggleError) {
      console.error(
        "Toggle coupon error:",
        toggleError
      );

      setError(
        toggleError?.message ||
          "تعذر تحديث الكوبون."
      );
    }
  }

  function copyCode(code) {
    try {
      navigator.clipboard?.writeText(code);
      setNotice(`تم نسخ ${code}.`);
    } catch {
      setNotice(code);
    }
  }

  function formatPrice(value) {
    return Number(value || 0).toLocaleString(
      "ar-EG",
      {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }
    );
  }

  function formatDate(value) {
    if (!value) return "بدون حد";

    return new Date(value).toLocaleDateString(
      "ar-EG"
    );
  }

  function formatPhone(value) {
    const digits = String(value || "");

    if (digits.length !== 9) {
      return digits || "-";
    }

    return `0${digits}`;
  }

  return (
    <main
      className="admin-coupons-page"
      dir="rtl"
    >
      <div className="container">

        <div className="admin-coupons-head">

          <div>
            <span className="eyebrow">
              إدارة المتجر
            </span>

            <h1>
              🎟️ كوبونات الخصم
            </h1>

            <p>
              كوبون بقيمة ثابتة على حد أدنى للطلب،
              صلاحية محددة، ومرة واحدة لكل عميل.
              الخصم بيتحسب على إجمالي المنتجات بعد العروض،
              والحد الأدنى بيتقاس على نفس الرقم بدون الشحن.
            </p>
          </div>

        </div>

        {error && (
          <div
            className="admin-coupons-alert"
            role="alert"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            className="admin-coupons-success"
            role="status"
          >
            {notice}
          </div>
        )}

        {/* ================= CREATE ================= */}

        <section className="admin-coupons-card">

          <h2>
            كوبون جديد
          </h2>

          <form
            className="admin-coupons-form"
            onSubmit={handleCreate}
          >

            <div className="admin-coupons-field">
              <label htmlFor="coupon-code">
                الكود
              </label>

              <div className="admin-coupons-code-row">

                <input
                  id="coupon-code"
                  type="text"
                  dir="ltr"
                  value={form.code}
                  onChange={(event) =>
                    updateField(
                      "code",
                      event.target.value.toUpperCase()
                    )
                  }
                  placeholder="BRN-XXXXXX"
                />

                <button
                  type="button"
                  onClick={() =>
                    updateField(
                      "code",
                      generateCouponCode()
                    )
                  }
                >
                  توليد
                </button>

              </div>
            </div>

            <div className="admin-coupons-field">
              <label htmlFor="coupon-amount">
                قيمة الخصم (ج.م)
              </label>

              <input
                id="coupon-amount"
                type="number"
                min="1"
                step="1"
                value={form.discountAmount}
                onChange={(event) =>
                  updateField(
                    "discountAmount",
                    event.target.value
                  )
                }
              />
            </div>

            <div className="admin-coupons-field">
              <label htmlFor="coupon-min">
                الحد الأدنى للطلب (ج.م)
              </label>

              <input
                id="coupon-min"
                type="number"
                min="0"
                step="1"
                value={form.minOrderTotal}
                onChange={(event) =>
                  updateField(
                    "minOrderTotal",
                    event.target.value
                  )
                }
              />
            </div>

            <div className="admin-coupons-field">
              <label htmlFor="coupon-days">
                الصلاحية (أيام)
              </label>

              <input
                id="coupon-days"
                type="number"
                min="1"
                step="1"
                value={form.validDays}
                onChange={(event) =>
                  updateField(
                    "validDays",
                    event.target.value
                  )
                }
              />
            </div>

            <div className="admin-coupons-field">
              <label htmlFor="coupon-max">
                حد الاستخدام الكلي
              </label>

              <input
                id="coupon-max"
                type="number"
                min="1"
                step="1"
                value={form.maxUses}
                onChange={(event) =>
                  updateField(
                    "maxUses",
                    event.target.value
                  )
                }
                placeholder="فاضي = بدون حد"
              />
            </div>

            <div className="admin-coupons-field admin-coupons-field-wide">
              <label className="admin-coupons-checkbox">
                <input
                  type="checkbox"
                  checked={form.allowWithOffers}
                  onChange={(event) =>
                    updateField(
                      "allowWithOffers",
                      event.target.checked
                    )
                  }
                />

                <span>
                  الكوبون يتخصم فوق عروض المنتجات الحالية
                </span>
              </label>

              <p className="admin-coupons-hint">
                مفعّل (الافتراضي): الخصم بيتحسب على إجمالي المنتجات
                بعد العروض، والحد الأدنى بيتقاس على نفس الرقم.
                لو قفلته: الكوبون مبيشتغلش غير على سلة من غير أي
                خصم — والموقع بيحط عرض تلقائي على كل المنتجات،
                فمعناه إن الكوبون مش هيتستخدم.
              </p>
            </div>

            <div className="admin-coupons-field admin-coupons-field-wide">
              <label htmlFor="coupon-note">
                ملاحظة (اختياري)
              </label>

              <input
                id="coupon-note"
                type="text"
                value={form.note}
                onChange={(event) =>
                  updateField(
                    "note",
                    event.target.value
                  )
                }
                placeholder="مثال: حملة عملاء الطلبات الكبيرة"
              />
            </div>

            <button
              type="submit"
              className="admin-coupons-submit"
              disabled={saving}
            >
              {saving
                ? "جاري الإنشاء..."
                : "إنشاء الكوبون"}
            </button>

          </form>

        </section>

        {/* ================= LIST ================= */}

        <section className="admin-coupons-card">

          <h2>
            الكوبونات
          </h2>

          {loading ? (
            <p className="admin-coupons-empty">
              جاري التحميل...
            </p>
          ) : coupons.length === 0 ? (
            <p className="admin-coupons-empty">
              مفيش كوبونات لسه.
            </p>
          ) : (
            <div className="admin-coupons-table-wrap">
              <table className="admin-coupons-table">
                <thead>
                  <tr>
                    <th>الكود</th>
                    <th>الخصم</th>
                    <th>الحد الأدنى</th>
                    <th>الاستخدام</th>
                    <th>ينتهي</th>
                    <th>الحالة</th>
                    <th />
                  </tr>
                </thead>

                <tbody>
                  {coupons.map((coupon) => (
                    <tr key={coupon.id}>
                      <td>
                        <button
                          type="button"
                          className="admin-coupons-code"
                          onClick={() =>
                            copyCode(coupon.code)
                          }
                          title="نسخ الكود"
                        >
                          {coupon.code}
                        </button>
                      </td>

                      <td>
                        {formatPrice(
                          coupon.discount_amount
                        )}{" "}
                        ج.م
                      </td>

                      <td>
                        {formatPrice(
                          coupon.min_order_total
                        )}{" "}
                        ج.م
                      </td>

                      <td>
                        {coupon.used_count} /{" "}
                        {coupon.max_uses ??
                          "بدون حد"}
                      </td>

                      <td>
                        {formatDate(
                          coupon.valid_until
                        )}
                      </td>

                      <td>
                        <span
                          className={
                            coupon.active
                              ? "admin-coupons-badge active"
                              : "admin-coupons-badge"
                          }
                        >
                          {coupon.active
                            ? "شغال"
                            : "موقوف"}
                        </span>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="admin-coupons-toggle"
                          onClick={() =>
                            handleToggle(coupon)
                          }
                        >
                          {coupon.active
                            ? "إيقاف"
                            : "تشغيل"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </section>

        {/* ================= REDEMPTIONS ================= */}

        <section className="admin-coupons-card">

          <h2>
            آخر استخدامات الكوبونات
          </h2>

          {redemptions.length === 0 ? (
            <p className="admin-coupons-empty">
              مفيش استخدامات لسه.
            </p>
          ) : (
            <div className="admin-coupons-table-wrap">
              <table className="admin-coupons-table">
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>الكود</th>
                    <th>رقم الطلب</th>
                    <th>الموبايل</th>
                    <th>الخصم</th>
                  </tr>
                </thead>

                <tbody>
                  {redemptions.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {formatDate(row.created_at)}
                      </td>
                      <td>{row.coupon_code}</td>
                      <td dir="ltr">
                        {row.order_number}
                      </td>
                      <td dir="ltr">
                        {formatPhone(row.phone)}
                      </td>
                      <td>
                        {formatPrice(row.amount)} ج.م
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </section>

      </div>
    </main>
  );
}
