import { formatPounds } from "../utils/formatPounds";
import bernaBadge from "../assets/berna-badge.png";
import "./reward-coupon-card.css";

const AR_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

// "2027-02-08" -> "8 فبراير 2027" (western digits, same as prices on the site)
function formatExpiry(value) {
  if (!value) return "بدون حد";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "بدون حد";
  return `${date.getDate()} ${AR_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/**
 * كارت «كوبون مشتريات» — النسخة الخضراء المعتمدة.
 * بياخد كائن الكوبون من get_order_reward_coupon / getRewardCouponForOrder:
 * { code, discount_amount, valid_until, min_order_total, used }
 */
export default function RewardCouponCard({ coupon }) {
  if (!coupon || !coupon.code) return null;

  const value = formatPounds(coupon.discount_amount);
  const minOrder = formatPounds(coupon.min_order_total ?? 2000);
  const digits = String(value).replace(/[^0-9]/g, "").length;
  const numSize = digits <= 3 ? "12.96cqw" : digits === 4 ? "9.26cqw" : "7.78cqw";

  return (
    <div className="bc-coupon">
      {coupon.used && (
        <div className="bc-coupon__used">الكوبون ده اتستخدم خلاص</div>
      )}

      <div className="bc-card" dir="rtl">
        <svg className="bc-card__hex" viewBox="0 0 1080 1350" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <pattern id="bcHex" width="52" height="90" patternUnits="userSpaceOnUse">
              <g fill="none" stroke="#e8b64a" strokeWidth="1.6" opacity="0.11">
                <polygon points="26,0 52,15 52,45 26,60 0,45 0,15" />
                <polygon points="0,45 26,60 26,90 0,105 -26,90 -26,60" />
                <polygon points="52,45 78,60 78,90 52,105 26,90 26,60" />
              </g>
            </pattern>
          </defs>
          <rect width="1080" height="1350" fill="url(#bcHex)" />
        </svg>

        <div className="bc-card__frame" />
        <div className="bc-card__frame2" />

        <div className="bc-card__header">
          <div className="bc-brand">
            <span className="bc-brand__ar">بيرنا فوودز</span>
            <span className="bc-brand__en">BERNA FOODS</span>
          </div>
          <div className="bc-icon">
            <img src={bernaBadge} alt="بيرنا فوودز" />
          </div>
        </div>

        <div className="bc-card__h1">مبروك!</div>
        <div className="bc-card__h2">كسبت كوبون مشتريات</div>

        <div className="bc-ticket">
          <div className="bc-ticket__top">
            <div className="bc-ticket__label">قيمة الكوبون</div>
            <div className="bc-ticket__value">
              <span className="bc-ticket__num" style={{ fontSize: numSize }}>{value}</span>
              <span className="bc-ticket__cur">ج.م</span>
            </div>
            <div className="bc-ticket__sub">هدية من بيرنا ليكي</div>
          </div>

          <div className="bc-ticket__perf" />
          <i className="bc-ticket__notch bc-ticket__notch--l" />
          <i className="bc-ticket__notch bc-ticket__notch--r" />

          <div className="bc-ticket__stub">
            <div className="bc-ticket__stub-label">كود الكوبون</div>
            <div className="bc-ticket__stub-code" dir="ltr">{coupon.code}</div>
          </div>
        </div>

        <ul className="bc-terms">
          <li><i className="bc-dot" /><span>صالح لحد <b>{formatExpiry(coupon.valid_until)}</b></span></li>
          <li><i className="bc-dot" /><span>على أوردر من <b>{minOrder} ج.م</b> أو أكتر</span></li>
          <li><i className="bc-dot" /><span>مرة واحدة بس</span></li>
          <li><i className="bc-dot" /><span>تقدر تستخدمه أنت أو حد من حبايبك</span></li>
        </ul>

        <div className="bc-footer">
          بيرنا فوودز<span className="bc-sep">·</span>ليكي يا ست البيت<span className="bc-sep">·</span>berna-foods.vercel.app
        </div>
      </div>

      <p className="bc-coupon__note">وكل ما الأوردر كبر، الكوبون اللي تكسبه بيكبر.</p>
    </div>
  );
}
