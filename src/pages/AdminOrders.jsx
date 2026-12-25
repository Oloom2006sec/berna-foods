import { useEffect, useMemo, useState } from "react";

import {
  getAllOrders,
  updateOrderStatus,
  updateDepositStatus,
  updateOrderShipmentCode,
} from "../services/orderService";

import { supabase } from "../lib/supabase";
import { getRewardCouponForOrder } from "../services/couponService";

const statusLabels = {
  new: "جديد",
  preparing: "جاري التجهيز",
  out_for_delivery: "خرج للتوصيل",
  delivered: "تم التسليم",
  cancelled: "ملغي",
};

const paymentLabels = {
  deposit_required: "جدية الحجز مطلوبة",
  deposit_pending: "في انتظار مراجعة جدية الحجز",
  deposit_paid: "تم دفع جدية الحجز",
  fully_paid: "مدفوع بالكامل",
};

const receiptLabels = {
  not_uploaded: "لم يتم رفع الإيصال",
  uploaded: "في انتظار مراجعة الإيصال",
  approved: "تم اعتماد الإيصال",
  rejected: "تم رفض الإيصال",
};

const TRASH_RETENTION_DAYS = 30;
// Trashed orders older than the retention period are removed for good when the
// orders page loads. Set to false to keep them until "empty trash".
const TRASH_AUTO_PURGE = true;

function getTrashDaysLeft(order) {
  const deletedAt = new Date(order.deleted_at).getTime();
  if (!Number.isFinite(deletedAt)) return TRASH_RETENTION_DAYS;
  const elapsedDays = (Date.now() - deletedAt) / 86400000;
  return Math.ceil(TRASH_RETENTION_DAYS - elapsedDays);
}

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [processingOrder, setProcessingOrder] = useState("");
  const [selectedOrders, setSelectedOrders] = useState([]);
  const [trashedOrders, setTrashedOrders] = useState([]);
  const [view, setView] = useState("orders");
  const [deleting, setDeleting] = useState(false);

  // كود الشحنة: مسودة التعديل لكل طلب قبل الحفظ
  const [shipmentDrafts, setShipmentDrafts] = useState({});

  // ================= SEARCH & FILTERS =================

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");

  async function loadOrders() {
    try {
      setLoading(true);
      setError("");

      const data = await getAllOrders();
      const all = Array.isArray(data) ? data : [];
      const expired = all.filter(
        (order) =>
          order.deleted_at &&
          getTrashDaysLeft(order) <= 0
      );
      let kept = all;
      if (TRASH_AUTO_PURGE && expired.length > 0) {
        // Only rows that have been in the trash for the full retention period.
        const { data: purged, error: purgeError } = await supabase
          .from("orders")
          .delete()
          .in("order_number", expired.map((order) => order.order_number))
          .not("deleted_at", "is", null)
          .select("order_number");
        if (!purgeError && Array.isArray(purged)) {
          const gone = new Set(purged.map((row) => row.order_number));
          kept = all.filter((order) => !gone.has(order.order_number));
        }
      }
      setOrders(kept.filter((order) => !order.deleted_at));
      setTrashedOrders(kept.filter((order) => order.deleted_at));
    } catch (error) {
      console.error("Load orders error:", error);

      setError(
        error?.message ||
          "تعذر تحميل الطلبات."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOrders();
  }, []);

  // ================= FILTERED ORDERS =================

  const filteredOrders = useMemo(() => {
    const search = searchTerm
      .trim()
      .toLowerCase();

    return orders.filter((order) => {
      // ---------------- SEARCH ----------------

      const searchableText = [
        order.order_number,
        order.customer_name,
        order.customer_phone,
        order.customer_phone_secondary,
        order.customer_whatsapp_phone,
        order.customer_email,
        order.governorate,
        order.area,
        order.address,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch =
        !search ||
        searchableText.includes(search);

      // ---------------- STATUS ----------------

      const matchesStatus =
        statusFilter === "all" ||
        order.status === statusFilter;

      // ---------------- PAYMENT ----------------

      const matchesPayment =
        paymentFilter === "all" ||
        order.payment_status === paymentFilter;

      return (
        matchesSearch &&
        matchesStatus &&
        matchesPayment
      );
    });
  }, [
    orders,
    searchTerm,
    statusFilter,
    paymentFilter,
  ]);

  function clearFilters() {
    setSearchTerm("");
    setStatusFilter("all");
    setPaymentFilter("all");
  }

  const hasActiveFilters =
    searchTerm.trim() !== "" ||
    statusFilter !== "all" ||
    paymentFilter !== "all";

  // ================= STATUS =================

  async function handleStatusChange(
    orderNumber,
    status
  ) {
    try {
      setProcessingOrder(orderNumber);

      await updateOrderStatus(
        orderNumber,
        status
      );

      await loadOrders();
    } catch (error) {
      console.error(error);

      alert(
        error?.message ||
          "تعذر تحديث حالة الطلب."
      );
    } finally {
      setProcessingOrder("");
    }
  }

  // ================= VIEW RECEIPT =================

  async function viewReceipt(order) {
    if (!order.receipt_url) {
      alert(
        "لا يوجد إيصال تحويل مرفوع لهذا الطلب."
      );
      return;
    }

    try {
      setProcessingOrder(
        order.order_number
      );

      const { data, error } =
        await supabase.storage
          .from("order-receipts")
          .createSignedUrl(
            order.receipt_url,
            60 * 10
          );

      if (error) {
        console.error(
          "Create receipt signed URL error:",
          error
        );

        throw new Error(
          "تعذر فتح إيصال التحويل."
        );
      }

      if (!data?.signedUrl) {
        throw new Error(
          "تعذر إنشاء رابط إيصال التحويل."
        );
      }

      window.open(
        data.signedUrl,
        "_blank",
        "noopener,noreferrer"
      );
    } catch (error) {
      console.error(error);

      alert(
        error?.message ||
          "حدث خطأ أثناء فتح إيصال التحويل."
      );
    } finally {
      setProcessingOrder("");
    }
  }

  // ================= APPROVE DEPOSIT =================

  async function handleDepositPaid(order) {
    const depositAmount = Number(
      order.deposit_amount || 0
    );

    const confirmed = window.confirm(
      `هل تؤكد استلام مبلغ جدية الحجز ${formatPrice(
        depositAmount
      )} ج.م للطلب ${order.order_number}؟`
    );

    if (!confirmed) return;

    try {
      setProcessingOrder(
        order.order_number
      );

      await updateDepositStatus(
        order.order_number,
        depositAmount
      );

      const { error } = await supabase
        .from("orders")
        .update({
          receipt_status: "approved",
          updated_at:
            new Date().toISOString(),
        })
        .eq(
          "order_number",
          order.order_number
        );

      if (error) {
        console.error(
          "Receipt approval update error:",
          error
        );

        throw new Error(
          "تم تحديث الدفع لكن تعذر تحديث حالة الإيصال."
        );
      }

      await loadOrders();
    } catch (error) {
      console.error(error);

      alert(
        error?.message ||
          "تعذر تحديث حالة جدية الحجز."
      );
    } finally {
      setProcessingOrder("");
    }
  }

  // ================= DELETE ORDERS (always asks first) =================
  function toggleSelected(orderNumber) {
    setSelectedOrders((current) =>
      current.includes(orderNumber)
        ? current.filter((value) => value !== orderNumber)
        : [...current, orderNumber]
    );
  }

  // Move to trash (soft delete): the order can be restored for 30 days.
  async function deleteOrders(targets) {
    if (!targets.length || deleting) return;
    const preview = targets
      .slice(0, 10)
      .map((order) => `${order.order_number} - ${order.customer_name || "بدون اسم"}`)
      .join("\n");
    const more = targets.length > 10 ? `\n... و ${targets.length - 10} طلب آخر` : "";
    const confirmed = window.confirm(
      `نقل ${targets.length} طلب إلى السلة؟\nتقدر ترجعه خلال ${TRASH_RETENTION_DAYS} يوم.\n\n${preview}${more}`
    );
    if (!confirmed) return;
    await runTrashChange(
      targets,
      { deleted_at: new Date().toISOString() },
      "تعذر نقل الطلبات إلى السلة. تأكد إنك شغلت إعداد Supabase (عمود deleted_at)."
    );
    setSelectedOrders([]);
  }

  async function restoreOrders(targets) {
    if (!targets.length || deleting) return;
    await runTrashChange(
      targets,
      { deleted_at: null },
      "تعذر استرجاع الطلبات."
    );
  }

  async function runTrashChange(targets, changes, failMessage) {
    try {
      setDeleting(true);
      const numbers = targets.map((order) => order.order_number);
      const { data, error } = await supabase
        .from("orders")
        .update(changes)
        .in("order_number", numbers)
        .select("order_number");
      if (error) {
        console.error("Trash change error:", error);
        throw new Error(failMessage);
      }
      const changedCount = Array.isArray(data) ? data.length : 0;
      if (changedCount < numbers.length) {
        throw new Error(
          changedCount === 0
            ? failMessage
            : `تم ${changedCount} من ${numbers.length} فقط.`
        );
      }
    } catch (error) {
      console.error(error);
      alert(error?.message || failMessage);
    } finally {
      setDeleting(false);
      await loadOrders();
    }
  }

  // Permanent delete: only from the trash, always asks first.
  async function deleteForever(targets) {
    if (!targets.length || deleting) return;
    const preview = targets
      .slice(0, 10)
      .map((order) => `${order.order_number} - ${order.customer_name || "بدون اسم"}`)
      .join("\n");
    const more = targets.length > 10 ? `\n... و ${targets.length - 10} طلب آخر` : "";
    const confirmed = window.confirm(
      `حذف ${targets.length} طلب نهائيًا من السلة؟\nلا يمكن التراجع.\n\n${preview}${more}`
    );
    if (!confirmed) return;
    try {
      setDeleting(true);
      const numbers = targets.map((order) => order.order_number);
      const { data, error } = await supabase
        .from("orders")
        .delete()
        .in("order_number", numbers)
        .not("deleted_at", "is", null)
        .select("order_number");
      if (error) {
        console.error("Delete forever error:", error);
        throw new Error("تعذر الحذف النهائي.");
      }
      const deletedCount = Array.isArray(data) ? data.length : 0;
      if (deletedCount < numbers.length) {
        throw new Error(
          deletedCount === 0
            ? "لم يتم حذف أي طلب. غالبًا صلاحية الحذف غير مفعلة في Supabase."
            : `تم حذف ${deletedCount} من ${numbers.length} فقط.`
        );
      }
    } catch (error) {
      console.error(error);
      alert(error?.message || "تعذر الحذف النهائي.");
    } finally {
      setDeleting(false);
      await loadOrders();
    }
  }

  // ================= REJECT RECEIPT =================

  async function handleRejectReceipt(order) {
    const confirmed = window.confirm(
      `هل تريد رفض إيصال التحويل للطلب ${order.order_number}؟`
    );

    if (!confirmed) return;

    try {
      setProcessingOrder(
        order.order_number
      );

      const { error } = await supabase
        .from("orders")
        .update({
          receipt_status: "rejected",
          payment_status:
            "deposit_required",
          updated_at:
            new Date().toISOString(),
        })
        .eq(
          "order_number",
          order.order_number
        );

      if (error) {
        console.error(
          "Reject receipt error:",
          error
        );

        throw new Error(
          "تعذر رفض إيصال التحويل."
        );
      }

      await loadOrders();
    } catch (error) {
      console.error(error);

      alert(
        error?.message ||
          "حدث خطأ أثناء رفض الإيصال."
      );
    } finally {
      setProcessingOrder("");
    }
  }

  async function handleShipmentCodeSave(order) {
    const draft =
      shipmentDrafts[order.order_number];

    const code = String(
      draft === undefined
        ? order.shipment_code || ""
        : draft
    ).trim();

    if (!code) {
      alert("اكتب كود الشحنة الأول.");
      return;
    }

    try {
      setProcessingOrder(order.order_number);

      await updateOrderShipmentCode(
        order.order_number,
        code
      );

      setShipmentDrafts((current) => {
        const next = { ...current };
        delete next[order.order_number];
        return next;
      });

      await loadOrders();
    } catch (error) {
      console.error(error);

      alert(
        error?.message ||
          "تعذر تحديث كود الشحنة."
      );
    } finally {
      setProcessingOrder("");
    }
  }

  async function sendPaymentConfirmation(order) {
    const phone = String(order.customer_whatsapp_phone || "")
      .replace(/\D/g, "");
    const whatsappPhone = phone.startsWith("20")
      ? phone
      : phone.startsWith("0")
        ? `2${phone}`
        : phone.startsWith("1")
          ? `20${phone}`
          : phone;

    if (!whatsappPhone) {
      alert("العميل لم يضف رقم واتساب. تواصل معه عبر رقم الموبايل.");
      return;
    }

    const trackingUrl =
      `${window.location.origin}/track-order?order=` +
      encodeURIComponent(order.order_number);
    /*
      كوبون المكافأة: بيتصدر في الداتابيز وقت التأكيد،
      فبنقراه هنا ونضيف سطره للرسالة.
    */
    let rewardCoupon = null;

    try {
      rewardCoupon = await getRewardCouponForOrder(
        order.order_number
      );
    } catch (couponError) {
      console.error("Reward coupon error:", couponError);
    }

    const couponLines =
      rewardCoupon && Number(rewardCoupon.used_count || 0) === 0
        ? [
            `🎉 مبروك! كسبت كوبون مشتريات بقيمة ${formatPrice(rewardCoupon.discount_amount)} ج.م — تقدر تستخدمه أنت أو حد من حبايبك.`,
            `كود الكوبون: ${rewardCoupon.code}`,
            `صالح لحد ${rewardCoupon.valid_until ? new Date(rewardCoupon.valid_until).toLocaleDateString("ar-EG") : "بدون حد"} — على أوردر من ${formatPrice(rewardCoupon.min_order_total)} ج.م أو أكتر، مرة واحدة، ومربوط برقم الموبايل اللي طلبت بيه.`,
          ]
        : [];

    const message = [
      `أهلًا ${order.customer_name || ""}،`,
      `تم اعتماد جدية الحجز وتأكيد طلبك رقم ${order.order_number}.`,
      "سيتم شحن الطلب خلال يومي عمل من تاريخ استلام قيمة الشحن.",
      ...couponLines,
      `تتبع طلبك من هنا (هتحتاج رقم الموبايل اللي طلبت بيه): ${trackingUrl}`,
      "في حالة إرجاع الطلب يتحمل العميل قيمة الشحن.",
      "شكرًا لاختيارك بيرنا فوودز ❤️",
    ].join("\n\n");

    window.open(
      `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  /*
    رسالة التسليم + كوبون المكافأة.
    الكوبون بيتصدر في الداتابيز وقت التسجيل «تم التسليم»،
    فبنقراه هنا ونبعته للعميل.
  */
  async function sendDeliveryMessage(order) {
    const phone = String(order.customer_whatsapp_phone || "")
      .replace(/\D/g, "");
    const whatsappPhone = phone.startsWith("20")
      ? phone
      : phone.startsWith("0")
        ? `2${phone}`
        : phone.startsWith("1")
          ? `20${phone}`
          : phone;

    if (!whatsappPhone) {
      alert("العميل لم يضف رقم واتساب. تواصل معه عبر رقم الموبايل.");
      return;
    }

    let rewardCoupon = null;

    try {
      rewardCoupon = await getRewardCouponForOrder(order.order_number);
    } catch (couponError) {
      console.error("Reward coupon error:", couponError);
    }

    const trackingUrl =
      `${window.location.origin}/track-order?order=` +
      encodeURIComponent(order.order_number);

    const couponLines =
      rewardCoupon && rewardCoupon.active && Number(rewardCoupon.used_count || 0) === 0
        ? [
            `🎉 مبروك! كسبت كوبون مشتريات بقيمة ${formatPrice(rewardCoupon.discount_amount)} ج.م — تقدر تستخدمه أنت أو حد من حبايبك.`,
            `كود الكوبون: ${rewardCoupon.code}`,
            `صالح لحد ${rewardCoupon.valid_until ? new Date(rewardCoupon.valid_until).toLocaleDateString("ar-EG") : "بدون حد"} — مرة واحدة، ومربوط برقم الموبايل اللي طلبت بيه.`,
            "وكل ما الأوردر كبر، الكوبون اللي تكسبه بيكبر.",
          ]
        : [];

    const message = [
      `أهلًا ${order.customer_name || ""}،`,
      `طلبك رقم ${order.order_number} وصل واتسلم — شكرًا لثقتك في بيرنا فوودز ❤️`,
      ...couponLines,
      `تتبع طلبك من هنا (هتحتاج رقم الموبايل اللي طلبت بيه): ${trackingUrl}`,
    ].join("\n\n");

    window.open(
      `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  // ================= HELPERS =================

  function formatPrice(value) {
    return Number(
      value || 0
    ).toLocaleString(
      "ar-EG",
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    );
  }

  function formatDate(value) {
    if (!value) return "-";

    return new Date(value).toLocaleString(
      "ar-EG"
    );
  }

  function getVariantText(item) {
    const parts = [];

    if (item.weight) {
      parts.push(item.weight);
    }

    if (item.packageType) {
      parts.push(item.packageType);
    }

    return parts.join(" — ");
  }

  function getReceiptStatus(order) {
    return (
      receiptLabels[
        order.receipt_status
      ] ||
      order.receipt_status ||
      "غير معروف"
    );
  }

  function getStatusClass(status) {
    return (
      {
        new: "new",
        preparing: "preparing",
        out_for_delivery:
          "out-for-delivery",
        delivered: "delivered",
        cancelled: "cancelled",
      }[status] || "new"
    );
  }

  // ================= LOADING =================

  if (loading) {
    return (
      <main
        className="admin-orders-page compact-admin-orders"
        dir="rtl"
      >
        <div className="container">
          <div className="admin-empty">
            <div>⏳</div>

            <h2>
              جاري تحميل الطلبات...
            </h2>
          </div>
        </div>
      </main>
    );
  }

  // ================= TRASH VIEW =================
  if (view === "trash") {
    return (
      <main
        className="admin-orders-page compact-admin-orders"
        dir="rtl"
      >
        <div className="container">
          <div className="orders-view-tabs">
            <button
              type="button"
              className="orders-view-tab"
              onClick={() => setView("orders")}
            >
              الطلبات ({orders.length})
            </button>
            <button type="button" className="orders-view-tab active">
              🗑 السلة ({trashedOrders.length})
            </button>
          </div>

          <div className="orders-page-header">
            <div>
              <h1>سلة المحذوفات</h1>
              <p>
                الطلبات هنا مخفية من القائمة والإحصائيات. تتمسح نهائيًا بعد{" "}
                {TRASH_RETENTION_DAYS} يوم.
              </p>
            </div>
            {trashedOrders.length > 0 && (
              <div className="orders-page-actions">
                <button
                  type="button"
                  className="order-delete-btn"
                  disabled={deleting}
                  onClick={() => deleteForever(trashedOrders)}
                >
                  إفراغ السلة
                </button>
              </div>
            )}
          </div>

          {error && <div className="admin-empty"><p>{error}</p></div>}

          {trashedOrders.length === 0 ? (
            <div className="admin-empty">
              <div>🗑</div>
              <h2>السلة فاضية</h2>
            </div>
          ) : (
            <div className="admin-orders-compact">
              {trashedOrders.map((order) => (
                <article
                  className="admin-order-card-compact"
                  key={order.order_number}
                >
                  <div className="order-compact-top">
                    <div className="order-identity">
                      <span className="order-number">{order.order_number}</span>
                      <span className="order-date">
                        {order.customer_name || "بدون اسم"} ·{" "}
                        {formatPrice(order.total)} ج.م
                      </span>
                    </div>
                    <div className="order-top-right">
                      <span className="order-date">
                        اتحذف {formatDate(order.deleted_at)} · باقي{" "}
                        {Math.max(0, getTrashDaysLeft(order))} يوم
                      </span>
                    </div>
                  </div>
                  <div className="order-delete-row">
                    <button
                      type="button"
                      className="orders-refresh-btn"
                      disabled={deleting}
                      onClick={() => restoreOrders([order])}
                    >
                      ↩ استرجاع
                    </button>
                    <button
                      type="button"
                      className="order-delete-btn"
                      disabled={deleting}
                      onClick={() => deleteForever([order])}
                    >
                      حذف نهائي
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <main
      className="admin-orders-page compact-admin-orders"
      dir="rtl"
    >
      <div className="container">

        {/* ================= PAGE HEADER ================= */}

        <div className="orders-view-tabs">
          <button type="button" className="orders-view-tab active">
            الطلبات ({orders.length})
          </button>
          <button
            type="button"
            className="orders-view-tab"
            onClick={() => setView("trash")}
          >
            🗑 السلة ({trashedOrders.length})
          </button>
        </div>

        <div className="orders-page-header">

          <div>
            <span className="eyebrow">
              BERNA FOODS
            </span>

            <h1>
              إدارة الطلبات
            </h1>

            <p>
              متابعة الطلبات وحالة الدفع والإيصالات.
            </p>
          </div>

          <div className="orders-page-actions">

            <button
              type="button"
              className="orders-refresh-btn"
              onClick={loadOrders}
              disabled={loading}
            >
              🔄 تحديث
            </button>

            <div className="orders-count-box">
              <strong>
                {orders.length}
              </strong>

              <span>
                إجمالي الطلبات
              </span>
            </div>

          </div>

        </div>

        {/* ================= ERROR ================= */}

        {error && (
          <div className="checkout-error">
            {error}
          </div>
        )}

        {/* ================= SEARCH & FILTERS ================= */}

        <section className="orders-filters">

          <div className="orders-search-wrapper">

            <span className="orders-search-icon">
              🔎
            </span>

            <input
              type="text"
              className="orders-search-input"
              placeholder="ابحث برقم الطلب، اسم العميل، الموبايل، المحافظة أو المنطقة..."
              value={searchTerm}
              onChange={(event) =>
                setSearchTerm(
                  event.target.value
                )
              }
            />

            {searchTerm && (
              <button
                type="button"
                className="orders-search-clear"
                onClick={() =>
                  setSearchTerm("")
                }
                aria-label="مسح البحث"
              >
                ×
              </button>
            )}

          </div>

          <div className="orders-filter-group">

            <label>
              حالة الطلب
            </label>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value
                )
              }
            >
              <option value="all">
                كل الحالات
              </option>

              <option value="new">
                جديد
              </option>

              <option value="preparing">
                جاري التجهيز
              </option>

              <option value="out_for_delivery">
                خرج للتوصيل
              </option>

              <option value="delivered">
                تم التسليم
              </option>

              <option value="cancelled">
                ملغي
              </option>
            </select>

          </div>

          <div className="orders-filter-group">

            <label>
              حالة الدفع
            </label>

            <select
              value={paymentFilter}
              onChange={(event) =>
                setPaymentFilter(
                  event.target.value
                )
              }
            >
              <option value="all">
                كل حالات الدفع
              </option>

              <option value="deposit_required">
                جدية الحجز مطلوبة
              </option>

              <option value="deposit_pending">
                في انتظار مراجعة جدية الحجز
              </option>

              <option value="deposit_paid">
                تم دفع جدية الحجز
              </option>

              <option value="fully_paid">
                مدفوع بالكامل
              </option>
            </select>

          </div>

          {hasActiveFilters && (
            <button
              type="button"
              className="orders-clear-filters-btn"
              onClick={clearFilters}
            >
              ✕ مسح الفلاتر
            </button>
          )}

        </section>

        {/* ================= RESULTS INFO ================= */}

        <div className="orders-results-bar">

          <span>
            عرض{" "}
            <strong>
              {filteredOrders.length}
            </strong>{" "}
            من{" "}
            <strong>
              {orders.length}
            </strong>{" "}
            طلب
          </span>

          {hasActiveFilters && (
            <span className="orders-filter-active">
              🔎 يوجد فلتر/بحث مفعل
            </span>
          )}

        </div>

        {selectedOrders.length > 0 && (
          <div className="orders-bulk-bar">
            <span>تم تحديد {selectedOrders.length} طلب</span>
            <button
              type="button"
              className="order-delete-btn"
              disabled={deleting}
              onClick={() =>
                deleteOrders(
                  orders.filter((order) =>
                    selectedOrders.includes(order.order_number)
                  )
                )
              }
            >
              {deleting ? "جاري النقل..." : "🗑 نقل المحدد للسلة"}
            </button>
            <button
              type="button"
              className="orders-clear-filters-btn"
              disabled={deleting}
              onClick={() => setSelectedOrders([])}
            >
              إلغاء التحديد
            </button>
          </div>
        )}

        {/* ================= EMPTY ================= */}

        {!orders.length ? (

          <div className="admin-empty">

            <div>📦</div>

            <h2>
              لا توجد طلبات حتى الآن
            </h2>

            <p>
              عندما يقوم أحد العملاء بإنشاء
              طلب سيظهر هنا.
            </p>

          </div>

        ) : !filteredOrders.length ? (

          <div className="admin-empty orders-no-results">

            <div>🔎</div>

            <h2>
              لا توجد نتائج
            </h2>

            <p>
              لم نجد طلبات مطابقة للبحث أو الفلاتر الحالية.
            </p>

            <button
              type="button"
              className="orders-clear-filters-btn"
              onClick={clearFilters}
            >
              مسح البحث والفلاتر
            </button>

          </div>

        ) : (

          <div className="admin-orders-compact">

            {filteredOrders.map((order) => {

              const items =
                Array.isArray(order.items)
                  ? order.items
                  : [];

              const isProcessing =
                processingOrder ===
                order.order_number;

              const hasReceipt =
                Boolean(
                  order.receipt_url
                );

              const receiptUploaded =
                order.receipt_status ===
                "uploaded";

              const receiptRejected =
                order.receipt_status ===
                "rejected";

              const depositRequired =
                order.payment_status ===
                "deposit_required";

              const depositPending =
                order.payment_status ===
                "deposit_pending";

              return (
                <article
                  className="admin-order-card-compact"
                  key={
                    order.order_number
                  }
                >

                  {/* ================= TOP BAR ================= */}

                  <div className="order-compact-top">

                    <div className="order-identity">
                      <input
                        type="checkbox"
                        className="order-select-checkbox"
                        aria-label={`تحديد الطلب ${order.order_number}`}
                        checked={selectedOrders.includes(order.order_number)}
                        onChange={() => toggleSelected(order.order_number)}
                      />

                      <span className="order-number">
                        {order.order_number}
                      </span>

                      <span className="order-date">
                        {formatDate(
                          order.created_at
                        )}
                      </span>

                    </div>

                    <div className="order-top-right">

                      <span
                        className={`order-status-badge ${getStatusClass(
                          order.status
                        )}`}
                      >
                        {statusLabels[
                          order.status
                        ] ||
                          order.status ||
                          "غير معروف"}
                      </span>

                      <select
                        className="order-status-select"
                        value={
                          order.status ||
                          "new"
                        }
                        disabled={
                          isProcessing
                        }
                        onChange={(event) =>
                          handleStatusChange(
                            order.order_number,
                            event.target.value
                          )
                        }
                      >
                        <option value="new">
                          جديد
                        </option>

                        <option value="preparing">
                          جاري التجهيز
                        </option>

                        <option value="out_for_delivery">
                          خرج للتوصيل
                        </option>

                        <option value="delivered">
                          تم التسليم
                        </option>

                        <option value="cancelled">
                          ملغي
                        </option>
                      </select>

                    </div>

                  </div>

                  {/* ================= MAIN GRID ================= */}

                  <div className="order-compact-grid">

                    {/* CUSTOMER */}

                    <section className="order-info-box">

                      <div className="order-box-title">
                        👤 بيانات العميل
                      </div>

                      <div className="customer-main-name">
                        {order.customer_name ||
                          "-"}
                      </div>

                      <div className="customer-info-line">
                        📱{" "}
                        {order.customer_phone ||
                          "-"}
                      </div>

                      {order.customer_phone_secondary && (
                        <div className="customer-info-line">
                          📱 {order.customer_phone_secondary}
                        </div>
                      )}

                      {order.customer_whatsapp_phone && (
                        <div className="customer-info-line">
                          💬 واتساب: {order.customer_whatsapp_phone}
                        </div>
                      )}

                      {order.customer_email && (
                        <div className="customer-info-line">
                          ✉️ {order.customer_email}
                        </div>
                      )}

                      <div className="customer-info-line">
                        📍{" "}
                        {order.governorate ||
                          "-"}
                        {" - "}
                        {order.area || "-"}
                      </div>

                      <div className="customer-info-line">
                        🏠{" "}
                        {order.address ||
                          "-"}
                      </div>

                      {order.notes && (
                        <div className="customer-notes">
                          📝 {order.notes}
                        </div>
                      )}

                    </section>

                    {/* PRODUCTS */}

                    <section className="order-info-box order-products-box">

                      <div className="order-box-title">
                        🍯 المنتجات
                      </div>

                      <div className="compact-products-list">

                        {items.map(
                          (item, index) => {

                            const key =
                              item.sku ||
                              item.id ||
                              `${order.order_number}-${index}`;

                            const variantText =
                              getVariantText(
                                item
                              );

                            return (
                              <div
                                className="compact-product-row"
                                key={key}
                              >

                                <div className="compact-product-main">

                                  <span className="compact-product-icon">
                                    {item.icon ||
                                      "🍯"}
                                  </span>

                                  <div>

                                    <strong>
                                      {item.name}
                                    </strong>

                                    <small>
                                      {variantText ||
                                        "مواصفة غير محددة"}

                                      {item.sku && (
                                        <>
                                          {" • SKU: "}
                                          {item.sku}
                                        </>
                                      )}
                                    </small>

                                  </div>

                                </div>

                                <div className="compact-product-price">

                                  <span>
                                    ×
                                    {
                                      item.quantity
                                    }
                                  </span>

                                  <strong>
                                    {formatPrice(
                                      item.price
                                    )}{" "}
                                    ج.م
                                  </strong>

                                </div>

                              </div>
                            );
                          }
                        )}

                      </div>

                    </section>

                    {/* PAYMENT */}

                    <section className="order-info-box payment-box">

                      <div className="order-box-title">
                        💰 تفاصيل الدفع
                      </div>

                      <div className="payment-line">
                        <span>
                          الإجمالي
                        </span>

                        <strong>
                          {formatPrice(
                            order.total
                          )}{" "}
                          ج.م
                        </strong>
                      </div>

                      <div className="payment-line">
                        <span>
                          جدية الحجز المطلوبة
                        </span>

                        <strong>
                          {formatPrice(
                            order.deposit_amount
                          )}{" "}
                          ج.م
                        </strong>
                      </div>

                      <div className="payment-line">
                        <span>
                          جدية الحجز المدفوعة
                        </span>

                        <strong>
                          {formatPrice(
                            order.deposit_paid
                          )}{" "}
                          ج.م
                        </strong>
                      </div>

                      <div className="payment-line">
                        <span>
                          المتبقي
                        </span>

                        <strong>
                          {formatPrice(
                            order.remaining_amount
                          )}{" "}
                          ج.م
                        </strong>
                      </div>

                      <div className="payment-status-line">

                        <span>
                          حالة الدفع
                        </span>

                        <b>
                          {paymentLabels[
                            order.payment_status
                          ] ||
                            order.payment_status ||
                            "جدية الحجز مطلوبة"}
                        </b>

                      </div>

                    </section>

                    {/* SHIPMENT CODE */}

                    <section className="order-info-box">

                      <div className="order-box-title">
                        🚚 كود الشحنة
                      </div>

                      <div className="customer-info-line">
                        {order.shipment_code || "-"}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: "8px",
                          marginTop: "10px",
                        }}
                      >

                        <input
                          type="text"
                          dir="ltr"
                          value={
                            shipmentDrafts[
                              order.order_number
                            ] ?? order.shipment_code ?? ""
                          }
                          onChange={(event) =>
                            setShipmentDrafts(
                              (current) => ({
                                ...current,
                                [order.order_number]:
                                  event.target.value,
                              })
                            )
                          }
                          placeholder="SH-XXXXXXXX"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: "8px 10px",
                            borderRadius: "8px",
                            border: "1px solid #ddd",
                          }}
                        />

                        <button
                          type="button"
                          onClick={() =>
                            handleShipmentCodeSave(order)
                          }
                          disabled={
                            processingOrder ===
                            order.order_number
                          }
                          style={{
                            padding: "8px 14px",
                            borderRadius: "8px",
                            border: "1px solid #c8911e",
                            background: "#c8911e",
                            color: "#fff",
                            fontWeight: "700",
                            cursor: "pointer",
                          }}
                        >
                          حفظ
                        </button>

                      </div>

                      <p
                        style={{
                          margin: "8px 0 0",
                          fontSize: "12px",
                          color: "#777",
                        }}
                      >
                        بيظهر للعميل في صفحة التتبع بعد مطابقة رقم الموبايل.
                        تقدر تستبدله برقم بوليصة الشحن.
                      </p>

                    </section>

                  </div>

                  {/* ================= RECEIPT ================= */}

                  {hasReceipt && (
                    <section className="compact-receipt-section">

                      <div className="compact-receipt-info">

                        <div>

                          <strong>
                            🧾 إيصال التحويل
                          </strong>

                          <span>
                            {getReceiptStatus(
                              order
                            )}
                          </span>

                        </div>

                        <span
                          className={
                            `compact-receipt-badge ` +
                            (
                              order.receipt_status ===
                              "approved"
                                ? "approved"
                                : order.receipt_status ===
                                  "rejected"
                                ? "rejected"
                                : "pending"
                            )
                          }
                        >
                          {getReceiptStatus(
                            order
                          )}
                        </span>

                      </div>

                      <div className="compact-receipt-actions">

                        <button
                          type="button"
                          className="receipt-view-btn"
                          disabled={
                            isProcessing
                          }
                          onClick={() =>
                            viewReceipt(
                              order
                            )
                          }
                        >
                          👁️ عرض الإيصال
                        </button>

                        {(receiptUploaded ||
                          depositPending) && (
                          <>
                            <button
                              type="button"
                              className="receipt-approve-btn"
                              disabled={
                                isProcessing
                              }
                              onClick={() =>
                                handleDepositPaid(
                                  order
                                )
                              }
                            >
                              {isProcessing
                                ? "جاري المعالجة..."
                                : `✓ اعتماد جدية الحجز ${formatPrice(
                                    order.deposit_amount
                                  )} ج.م`}
                            </button>

                            <button
                              type="button"
                              className="receipt-reject-btn"
                              disabled={
                                isProcessing
                              }
                              onClick={() =>
                                handleRejectReceipt(
                                  order
                                )
                              }
                            >
                              ✕ رفض الإيصال
                            </button>
                          </>
                        )}

                      </div>

                      {receiptUploaded && (
                        <div className="receipt-pending-message">
                          ⏳ تم رفع الإيصال وينتظر مراجعة الإدارة.
                        </div>
                      )}

                      {receiptRejected && (
                        <div className="receipt-rejected-message">
                          ⚠️ تم رفض الإيصال ويمكن للعميل رفع إيصال جديد.
                        </div>
                      )}

                    </section>
                  )}

                  {/* ================= NO RECEIPT ================= */}

                  {!hasReceipt &&
                    depositRequired && (
                      <section className="compact-no-receipt">

                        <div>

                          <strong>
                            📭 لم يتم رفع إيصال التحويل
                          </strong>

                          <span>
                            الطلب في انتظار تحويل جدية الحجز من العميل.
                          </span>

                        </div>

                        <button
                          type="button"
                          className="confirm-order-btn"
                          disabled={
                            isProcessing
                          }
                          onClick={() =>
                            handleDepositPaid(
                              order
                            )
                          }
                        >
                          {isProcessing
                            ? "جاري المعالجة..."
                            : `✓ تأكيد استلام جدية الحجز ${formatPrice(
                                order.deposit_amount
                              )} ج.م`}
                        </button>

                      </section>
                    )}

                  {order.status === "delivered" &&
                    order.customer_whatsapp_phone && (
                      <button
                        type="button"
                        className="receipt-approve-btn"
                        onClick={() =>
                          sendDeliveryMessage(order)
                        }
                      >
                        🎁 إرسال رسالة التسليم والكوبون عبر WhatsApp
                      </button>
                    )}
                  {["deposit_paid", "fully_paid"].includes(
                    order.payment_status
                  ) &&
                    order.status !== "cancelled" && (
                      order.customer_whatsapp_phone ? (
                        <button
                          type="button"
                          className="receipt-approve-btn"
                          onClick={() =>
                            sendPaymentConfirmation(order)
                          }
                        >
                          💬 إرسال تأكيد الطلب للعميل عبر WhatsApp
                        </button>
                      ) : (
                        <p className="receipt-pending-message">
                          لم يضف العميل رقم واتساب؛ تواصل معه على رقم الموبايل المسجل.
                        </p>
                      )
                    )}

                  {/* ================= TOTAL ================= */}

                  <div className="compact-order-total">

                    <div>
                      <span>
                        المنتجات
                      </span>

                      <strong>
                        {formatPrice(
                          order.subtotal
                        )}{" "}
                        ج.م
                      </strong>
                    </div>

                    <div>
                      <span>
                        الشحن
                      </span>

                      <strong>
                        {Number(
                          order.shipping
                        ) === 0
                          ? "مجاني"
                          : `${formatPrice(
                              order.shipping
                            )} ج.م`}
                      </strong>
                    </div>

                    <div className="compact-grand-total">

                      <span>
                        إجمالي الطلب
                      </span>

                      <strong>
                        {formatPrice(
                          order.total
                        )}{" "}
                        ج.م
                      </strong>

                    </div>

                  </div>

                  <div className="order-delete-row">
                    <button
                      type="button"
                      className="order-delete-btn"
                      disabled={deleting || isProcessing}
                      onClick={() => deleteOrders([order])}
                    >
                      🗑 نقل للسلة
                    </button>
                  </div>
                </article>
              );
            })}

          </div>
        )}

      </div>
    </main>
  );
}