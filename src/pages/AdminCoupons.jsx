import {
  useEffect,
  useState,
} from "react";

import {
  createCoupon,
  createRewardTier,
  deleteRewardTier,
  generateCouponCode,
  getRewardSettings,
  listCouponRedemptions,
  listCoupons,
  listRewardCoupons,
  listRewardTiers,
  saveRewardSettings,
  setCouponActive,
  updateRewardTier,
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

  const [rewardSettings, setRewardSettings] =
    useState(null);

  const [rewardCoupons, setRewardCoupons] =
    useState([]);

  const [savingSettings, setSavingSettings] =
    useState(false);

  const [rewardTiers, setRewardTiers] =
    useState([]);

  const [tierDrafts, setTierDrafts] =
    useState({});

  const [tierForm, setTierForm] =
    useState({ minOrderTotal: "", rewardAmount: "" });

  const [savingTier, setSavingTier] =
    useState("");

  async function loadAll() {
    try {
      setLoading(true);
      setError("");

      const [rows, uses, settings, rewards, tiers] =
        await Promise.all([
          listCoupons(),
          listCouponRedemptions(50),
          getRewardSettings(),
          listRewardCoupons(100),
          listRewardTiers(),
        ]);

      setCoupons(rows);
      setRedemptions(uses);
      setRewardSettings(settings);
      setRewardCoupons(rewards);
      setRewardTiers(tiers);
      setTierDrafts(
        Object.fromEntries(
          tiers.map((tier) => [
            tier.id,
            {
              minOrderTotal: String(tier.min_order_total),
              rewardAmount: String(tier.reward_amount),
            },
          ])
        )
      );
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

  async function handleSaveSettings(event) {
    event.preventDefault();

    if (!rewardSettings) {
      return;
    }

    setSavingSettings(true);
    setError("");
    setNotice("");

    try {
      const saved =
        await saveRewardSettings(rewardSettings);

      setRewardSettings(saved);
      setNotice("تم حفظ إعدادات كوبون المكافأة.");
    } catch (saveError) {
      console.error("Save reward settings error:", saveError);

      setError(
        saveError?.message ||
          "تعذر حفظ إعدادات كوبون المكافأة."
      );
    } finally {
      setSavingSettings(false);
    }
  }

  function updateRewardField(field, value) {
    setRewardSettings((current) =>
      current ? { ...current, [field]: value } : current
    );
  }

  function updateTierDraft(id, field, value) {
    setTierDrafts((current) => ({
      ...current,
      [id]: { ...current[id], [field]: value },
    }));
  }

  async function handleSaveTier(tier) {
    const draft = tierDrafts[tier.id];

    if (!draft) {
      return;
    }

    setSavingTier(tier.id);
    setError("");
    setNotice("");

    try {
      await updateRewardTier(tier.id, {
        minOrderTotal: draft.minOrderTotal,
        rewardAmount: draft.rewardAmount,
      });

      setNotice("تم تحديث الشريحة.");
      await loadAll();
    } catch (tierError) {
      console.error("Save reward tier error:", tierError);

      setError(tierError?.message || "تعذر تحديث الشريحة.");
    } finally {
      setSavingTier("");
    }
  }

  async function handleToggleTier(tier) {
    setError("");
    setNotice("");

    try {
      await updateRewardTier(tier.id, { active: !tier.active });
      await loadAll();
    } catch (tierError) {
      console.error("Toggle reward tier error:", tierError);

      setError(tierError?.message || "تعذر تحديث الشريحة.");
    }
  }

  async function handleDeleteTier(tier) {
    if (!window.confirm(`حذف شريحة ${formatPrice(tier.min_order_total)} ج.م؟`)) {
      return;
    }

    setError("");
    setNotice("");

    try {
      await deleteRewardTier(tier.id);
      setNotice("تم حذف الشريحة.");
      await loadAll();
    } catch (tierError) {
      console.error("Delete reward tier error:", tierError);

      setError(tierError?.message || "تعذر حذف الشريحة.");
    }
  }

  async function handleCreateTier(event) {
    event.preventDefault();

    setSavingTier("new");
    setError("");
    setNotice("");

    try {
      await createRewardTier({
        minOrderTotal: tierForm.minOrderTotal,
        rewardAmount: tierForm.rewardAmount,
      });

      setNotice("تمت إضافة الشريحة.");
      setTierForm({ minOrderTotal: "", rewardAmount: "" });
      await loadAll();
    } catch (tierError) {
      console.error("Create reward tier error:", tierError);

      setError(tierError?.message || "تعذر إضافة الشريحة.");
    } finally {
      setSavingTier("");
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

        {/* ================= REWARD SETTINGS ================= */}
        <section className="admin-coupons-card">
          <h2>
            كوبون المكافأة بعد الشراء
          </h2>
          <p className="admin-coupons-empty">
            العميل اللي أوردره يوصل مرحلة الاستلام بيتصدر له كوبون
            حسب شريحة قيمة الأوردر، مربوط برقم موبايله، يستخدمه في أوردر تاني مرة واحدة.
          </p>
          {rewardSettings ? (
            <form
              className="admin-coupons-form"
              onSubmit={handleSaveSettings}
            >
              <div className="admin-coupons-field">
                <label htmlFor="reward-min">
                  أقل قيمة أوردر يقبل الكوبون (ج.م)
                </label>
                <input
                  id="reward-min"
                  type="number"
                  min="0"
                  step="1"
                  value={rewardSettings.min_order_total}
                  onChange={(event) =>
                    updateRewardField("min_order_total", event.target.value)
                  }
                />
              </div>

              <div className="admin-coupons-field">
                <label htmlFor="reward-days">
                  الصلاحية (يوم)
                </label>
                <input
                  id="reward-days"
                  type="number"
                  min="1"
                  step="1"
                  value={rewardSettings.valid_days}
                  onChange={(event) =>
                    updateRewardField("valid_days", event.target.value)
                  }
                />
              </div>

              <div className="admin-coupons-field">
                <label htmlFor="reward-stage">
                  وقت الإصدار
                </label>
                <select
                  id="reward-stage"
                  value={rewardSettings.issue_stage}
                  onChange={(event) =>
                    updateRewardField("issue_stage", event.target.value)
                  }
                >
                  <option value="delivered">
                    عند استلام الأوردر (الافتراضي)
                  </option>
                  <option value="confirmed">
                    عند تأكيد الأوردر (اعتماد الشحن المقدم)
                  </option>
                </select>
              </div>

              <div className="admin-coupons-field">
                <label htmlFor="reward-cancel">
                  لو الأوردر اتلغي أو اترجع
                </label>
                <select
                  id="reward-cancel"
                  value={rewardSettings.cancel_on_cancel ? "yes" : "no"}
                  onChange={(event) =>
                    updateRewardField("cancel_on_cancel", event.target.value === "yes")
                  }
                >
                  <option value="yes">الكوبون يتلغي (لو لسه ماستخدمش)</option>
                  <option value="no">الكوبون يفضل زي ما هو</option>
                </select>
              </div>

              <div className="admin-coupons-field">
                <label htmlFor="reward-enabled">
                  الكوبونات شغالة
                </label>
                <select
                  id="reward-enabled"
                  value={rewardSettings.enabled ? "yes" : "no"}
                  onChange={(event) =>
                    updateRewardField("enabled", event.target.value === "yes")
                  }
                >
                  <option value="yes">شغالة</option>
                  <option value="no">موقوفة</option>
                </select>
              </div>

              <div className="admin-coupons-actions">
                <button type="submit" disabled={savingSettings}>
                  {savingSettings ? "جاري الحفظ..." : "حفظ الإعدادات"}
                </button>
              </div>
            </form>
          ) : (
            <p className="admin-coupons-empty">
              جاري تحميل الإعدادات...
            </p>
          )}
        </section>

        {/* ================= REWARD TIERS ================= */}
        <section className="admin-coupons-card">
          <h2>
            شرائح المكافأة
          </h2>
          <p className="admin-coupons-empty">
            أعلى شريحة يتحقق فيها الشرط هي اللي بتتطبق. تقدر تعدّل الأرقام أو تضيف شريحة جديدة في أي وقت.
          </p>
          {rewardTiers.length === 0 ? (
            <p className="admin-coupons-empty">
              مفيش شرائح لسه.
            </p>
          ) : (
            <div className="admin-coupons-table-wrap">
              <table className="admin-coupons-table">
                <thead>
                  <tr>
                    <th>أقل قيمة أوردر (ج.م)</th>
                    <th>قيمة الكوبون (ج.م)</th>
                    <th>الحالة</th>
                    <th>تعديل</th>
                  </tr>
                </thead>
                <tbody>
                  {rewardTiers.map((tier) => (
                    <tr key={tier.id}>
                      <td>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="admin-coupons-inline-input"
                          value={tierDrafts[tier.id]?.minOrderTotal ?? ""}
                          onChange={(event) =>
                            updateTierDraft(tier.id, "minOrderTotal", event.target.value)
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="admin-coupons-inline-input"
                          value={tierDrafts[tier.id]?.rewardAmount ?? ""}
                          onChange={(event) =>
                            updateTierDraft(tier.id, "rewardAmount", event.target.value)
                          }
                        />
                      </td>
                      <td>
                        <span
                          className={
                            tier.active
                              ? "admin-coupons-badge active"
                              : "admin-coupons-badge"
                          }
                        >
                          {tier.active ? "شغالة" : "موقوفة"}
                        </span>
                      </td>
                      <td className="admin-coupons-tier-actions">
                        <button
                          type="button"
                          className="admin-coupons-toggle"
                          onClick={() => handleSaveTier(tier)}
                          disabled={savingTier === tier.id}
                        >
                          {savingTier === tier.id ? "..." : "حفظ"}
                        </button>
                        <button
                          type="button"
                          className="admin-coupons-toggle"
                          onClick={() => handleToggleTier(tier)}
                        >
                          {tier.active ? "إيقاف" : "تشغيل"}
                        </button>
                        <button
                          type="button"
                          className="admin-coupons-toggle"
                          onClick={() => handleDeleteTier(tier)}
                        >
                          حذف
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form
            className="admin-coupons-form admin-coupons-tier-add"
            onSubmit={handleCreateTier}
          >
            <div className="admin-coupons-field">
              <label htmlFor="tier-min">
                شريحة جديدة: أقل قيمة أوردر (ج.م)
              </label>
              <input
                id="tier-min"
                type="number"
                min="1"
                step="1"
                value={tierForm.minOrderTotal}
                onChange={(event) =>
                  setTierForm((current) => ({
                    ...current,
                    minOrderTotal: event.target.value,
                  }))
                }
                placeholder="5000"
              />
            </div>
            <div className="admin-coupons-field">
              <label htmlFor="tier-amount">
                قيمة الكوبون (ج.م)
              </label>
              <input
                id="tier-amount"
                type="number"
                min="1"
                step="1"
                value={tierForm.rewardAmount}
                onChange={(event) =>
                  setTierForm((current) => ({
                    ...current,
                    rewardAmount: event.target.value,
                  }))
                }
                placeholder="1300"
              />
            </div>
            <div className="admin-coupons-actions">
              <button type="submit" disabled={savingTier === "new"}>
                {savingTier === "new" ? "جاري الإضافة..." : "إضافة شريحة"}
              </button>
            </div>
          </form>
        </section>

        {/* ================= REWARD COUPONS ================= */}
        <section className="admin-coupons-card">
          <h2>
            كوبونات المكافأة اللي اتصدرت
          </h2>
          {rewardCoupons.length === 0 ? (
            <p className="admin-coupons-empty">
              مفيش كوبونات مكافأة اتصدرت لسه.
            </p>
          ) : (
            <div className="admin-coupons-table-wrap">
              <table className="admin-coupons-table">
                <thead>
                  <tr>
                    <th>الكود</th>
                    <th>الموبايل</th>
                    <th>أوردر الشراء</th>
                    <th>القيمة</th>
                    <th>الشريحة</th>
                    <th>أقل أوردر</th>
                    <th>ينتهي</th>
                    <th>الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {rewardCoupons.map((coupon) => (
                    <tr key={coupon.id}>
                      <td>
                        <button
                          type="button"
                          className="admin-coupons-code"
                          onClick={() => copyCode(coupon.code)}
                          title="نسخ الكود"
                        >
                          {coupon.code}
                        </button>
                      </td>
                      <td dir="ltr">
                        {formatPhone(coupon.issued_phone)}
                      </td>
                      <td dir="ltr">
                        {coupon.issued_order_number || "-"}
                      </td>
                      <td>{formatPrice(coupon.discount_amount)} ج.م</td>
                      <td>
                        {coupon.issued_tier_min
                          ? `${formatPrice(coupon.issued_tier_min)} ج.م`
                          : "-"}
                      </td>
                      <td>{formatPrice(coupon.min_order_total)} ج.م</td>
                      <td>{formatDate(coupon.valid_until)}</td>
                      <td>
                        {coupon.used_count > 0 ? (
                          <span className="admin-coupons-badge">
                            اتستخدم
                          </span>
                        ) : (
                          <span className="admin-coupons-badge active">
                            لسه ماستعملش
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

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
