import { getGiftOfferForSku, openCartDrawer } from "../utils/giftOffers";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useCart } from "../context/CartContext";
import { useWishlist } from "../context/WishlistContext";
import { getDefaultVariant } from "../utils/productGroups";
import { getProductDetails } from "../data/productDetails";
import { getPromotionPricing } from "../utils/promotionPricing";
import { useStoreSettings } from "../context/StoreSettingsContext";
import CartAddedActions from "./CartAddedActions";
import ProductPopularityBadge from "./ProductPopularityBadge";
import { formatPounds, giftSavedText } from "../utils/formatPounds";

function buildWishlistItem(product) {
  const variants =
    product.customerVariants?.length
      ? product.customerVariants
      : product.variants || [];

  const firstVariant = variants[0] || {};

  return {
    id: product.id,
    groupId: product.id,
    name: product.name,
    category: product.category,
    icon: product.icon || "🍯",
    image: product.image || "",

    description:
      product.description ||
      `اختيارات متعددة من ${product.name}`,

    minPrice: product.minPrice,
    maxPrice: product.maxPrice,

    price: firstVariant.price,
    weight: firstVariant.weight,
    weightGrams: firstVariant.weightGrams,

    sku: firstVariant.sku,
    available: firstVariant.available ?? true,
  };
}

export default function ProductCard({ product }) {
  useStoreSettings();
  const { addToCart } = useCart();

  const { wishlist, toggleWishlist } =
    useWishlist();

  /*
    ============================================================
    CUSTOMER VARIANTS
    ============================================================
  */

  const variants = useMemo(() => {
    if (product?.customerVariants?.length) {
      return [...product.customerVariants].sort(
        (a, b) =>
          Number(a.weightGrams) -
          Number(b.weightGrams)
      );
    }

    return Array.isArray(product?.variants)
      ? [...product.variants].sort(
          (a, b) =>
            Number(a.weightGrams) -
            Number(b.weightGrams)
        )
      : [];
  }, [product]);

  /*
    ============================================================
    SELECTED VARIANT
    ============================================================
  */

  const [selectedSku, setSelectedSku] =
    useState(getDefaultVariant(variants)?.sku || "");

  /*
    ============================================================
    QUANTITY
    ============================================================
  */

  const [quantity, setQuantity] = useState(1);

  /*
    ============================================================
    ADDED STATE
    ============================================================
  */

  const [added, setAdded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  /*
    ============================================================
    CURRENT VARIANT
    ============================================================
  */

  const selectedVariant =
    variants.find(
      (variant) =>
        variant.sku === selectedSku
    ) || getDefaultVariant(variants);
  const promotion = selectedVariant
    ? getPromotionPricing(
        product.name,
        selectedVariant.price,
        selectedVariant.minOfferPrice,
        selectedVariant.sku
      )
    : null;
  const selectedGift = selectedVariant
    ? getGiftOfferForSku(selectedVariant.sku)
    : null;
  const otherGiftVariant = selectedGift
    ? null
    : variants.find((variant) => getGiftOfferForSku(variant.sku));
  const giftOffer =
    selectedGift ||
    (otherGiftVariant ? getGiftOfferForSku(otherGiftVariant.sku) : null);
  const giftWeightNote = otherGiftVariant?.weight || "";
  const reviews = getProductDetails(product.name)?.reviews || [];
  const averageRating = reviews.length
    ? (
        reviews.reduce(
          (sum, review) => sum + Number(review.rating || 0),
          0
        ) / reviews.length
      ).toFixed(1)
    : null;

  /*
    ============================================================
    WISHLIST
    ============================================================
  */

  const favorite = useMemo(() => {
    return wishlist.some(
      (item) =>
        item?.groupId === product.id ||
        item?.id === product.id ||
        item?.name === product.name
    );
  }, [
    wishlist,
    product.id,
    product.name,
  ]);

  /*
    ============================================================
    WISHLIST HANDLER
    ============================================================
  */

  function handleWishlist(event) {
    event.preventDefault();
    event.stopPropagation();

    const wishlistItem =
      buildWishlistItem(product);

    toggleWishlist(wishlistItem);

    window.dispatchEvent(
      new Event("wishlist-updated")
    );
  }

  /*
    ============================================================
    CHOOSE WEIGHT
    ============================================================
  */

  function chooseVariant(variant) {
    setSelectedSku(variant.sku);
    setQuantity(1);
    setAdded(false);
  }

  /*
    ============================================================
    QUANTITY
    ============================================================
  */

  function decreaseQuantity() {
    setQuantity((value) =>
      Math.max(1, value - 1)
    );

    setAdded(false);
  }

  function increaseQuantity() {
    setQuantity((value) => value + 1);
    setAdded(false);
  }

  /*
    ============================================================
    ADD TO CART
    ============================================================
  */

  function handleAddToCart(event) {
    event.preventDefault();
    event.stopPropagation();

    if (!selectedVariant) {
      return;
    }

    addToCart({
  ...selectedVariant,

  quantity,

  sku: selectedVariant.sku,

  price: Number(
    promotion?.price ?? selectedVariant.price
  ),
  originalPrice: promotion?.originalPrice ?? Number(selectedVariant.price),
  promotionId: promotion?.id || "",
  promotionLabel: promotion?.label || "",
  discountPercent: promotion?.discountPercent || 0,

  weight: selectedVariant.weight,

  weightGrams: Number(
    selectedVariant.weightGrams
  ),

  // IMPORTANT:
  // Keep the real product image in the cart
  image: product.image || "",

  // Keep fallback icon as well
  icon: product.icon || "🍯",
});
    setAdded(true);
  }

  function handleGiftClick(event) {
    event.preventDefault();
    event.stopPropagation();

    const giftVariant = selectedGift ? selectedVariant : otherGiftVariant;
    if (!giftVariant || !giftOffer) {
      return;
    }

    addToCart({
      ...giftVariant,
      quantity: Math.max(1, Number(giftOffer.buyQty) || 1),
      sku: giftVariant.sku,
      price: Number(giftVariant.price),
      originalPrice: Number(giftVariant.price),
      promotionId: "",
      promotionLabel: "",
      discountPercent: 0,
      weight: giftVariant.weight,
      weightGrams: Number(giftVariant.weightGrams),
      image: product.image || "",
      icon: product.icon || "🍯",
    });
    openCartDrawer();
  }

  return (
    <article className="product-card">

      {/* ======================================================
          PRODUCT IMAGE
          ====================================================== */}

      <div className="product-image-wrapper">

        <button
          type="button"
          className={`favorite-button ${
            favorite
              ? "favorite-button-active"
              : ""
          }`}
          onClick={handleWishlist}
          aria-pressed={favorite}
          aria-label={
            favorite
              ? `إزالة ${product.name} من المفضلة`
              : `إضافة ${product.name} للمفضلة`
          }
        >
          {favorite ? "♥" : "♡"}
        </button>

        <Link
          to={`/products/${product.id}`}
          className="product-title-link"
          aria-label={`عرض تفاصيل ${product.name}`}
        >
          <div className="product-image">
            {product.image && !imageFailed ? (
              <img
                src={product.image}
                alt={product.name}
                loading="lazy"
                onError={() => setImageFailed(true)}
                style={{
                  width: "82%",
                  height: "82%",
                  objectFit: "contain",
                  objectPosition: "center",
                  display: "block",
                  margin: "auto",
                  mixBlendMode: "multiply",
                }}
              />
            ) : (
              <span className="product-image-fallback" role="img" aria-label={product.name}>
                {product.icon || "🍯"}
              </span>
            )}
          </div>
        </Link>
      {promotion && (
        <span className="product-card-promo-tag">
          خصم {promotion.discountPercent}%
        </span>
      )}
      {giftOffer && (
        <button
          type="button"
          className="product-card-gift-tag"
          onClick={handleGiftClick}
          aria-label={`أضف ${giftOffer.buyQty} إلى السلة واحصل على ${giftOffer.freeQty} مجانًا`}
        >
          🎁 اشترِ {giftOffer.buyQty} واحصل على {giftOffer.freeQty} مجانًا
          {giftWeightNote ? ` (عبوة ${giftWeightNote})` : ""}
          {giftSavedText(giftOffer, selectedGift ? selectedVariant : otherGiftVariant)}
        </button>
      )}
      <ProductPopularityBadge
        productId={product.id}
        category={product.category}
        productName={product.name}
        className="product-popularity-overlay"
      />
      </div>

      {/* ======================================================
          PRODUCT INFORMATION
          ====================================================== */}

      <div className="product-info">

        <small>
          {product.category}
        </small>

        <h3>
          {product.name}
        </h3>

        {averageRating && (
          <div className="product-card-rating">
            <span aria-hidden="true">★★★★★</span>
            <strong>{averageRating}</strong>
            <small>({reviews.length} آراء)</small>
          </div>
        )}

        <p className="product-description">
          {product.description ||
            `اختيارات متعددة من ${product.name}`}
        </p>

        {/* ==================================================
            WEIGHT
            ================================================== */}

        {variants.length > 0 && (
          <div className="card-variant-selector">

            <strong>
              الوزن
            </strong>

            <div className="card-weight-options">

              {variants.map((variant) => {
                const isSelected =
                  selectedVariant?.sku ===
                  variant.sku;

                return (
                  <button
                    key={variant.sku}
                    type="button"
                    className={
                      isSelected
                        ? "card-weight-option selected"
                        : "card-weight-option"
                    }
                    onClick={() =>
                      chooseVariant(variant)
                    }
                  >
                    {variant.weight}
                  </button>
                );
              })}

            </div>
          </div>
        )}

        {/* ==================================================
            PRICE + PRODUCT DETAILS
            ================================================== */}

        <div className="card-price-details-row">

          {/* PRICE */}

          <div className={`card-price${promotion ? " card-price-promo" : ""}`}>
            {selectedVariant ? (
              promotion ? (
                <>
                  <del>
                    {formatPounds(promotion.originalPrice * quantity)} ج.م
                  </del>
                  <strong>
                    {formatPounds(promotion.price * quantity)} ج.م
                  </strong>
                  <span className="product-promo-badge">
                    -{promotion.discountPercent}%
                  </span>
                  <span className="saved-amount">
                    وفّرت {formatPounds((promotion.originalPrice - promotion.price) * quantity)} ج.م
                  </span>
                </>
              ) : (
                `${formatPounds(Number(selectedVariant.price) * quantity)} ج.م`
              )
            ) : "—"}
          </div>

          {/* PRODUCT DETAILS */}

          <Link
            to={`/products/${product.id}`}
            className="card-details-link"
          >
            تفاصيل المنتج
            <span className="card-details-arrow">
              ←
            </span>
          </Link>

        </div>

        {/* ==================================================
            QUANTITY
            ================================================== */}

        <div className="card-quantity-row">

          <strong>
            الكمية
          </strong>

          <div className="card-quantity-controls">

            <button
              type="button"
              onClick={decreaseQuantity}
              aria-label="تقليل الكمية"
            >
              −
            </button>

            <span>
              {quantity}
            </span>

            <button
              type="button"
              onClick={increaseQuantity}
              aria-label="زيادة الكمية"
            >
              +
            </button>

          </div>

        </div>

        {/* ==================================================
            ADD TO CART
            ================================================== */}

        {added ? (
          <CartAddedActions
            className="cart-added-actions-card"
            onContinue={() => setAdded(false)}
          />
        ) : (
          <button
            type="button"
            className="card-add-to-cart"
            onClick={handleAddToCart}
            disabled={!selectedVariant}
          >
            أضف للسلة
          </button>
        )}

      </div>
    </article>
  );
}