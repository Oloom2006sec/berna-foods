// Prices are shown as whole pounds; decimals only when the value really has them.
export function formatPounds(value) {
  const number = Number(value || 0);
  return Number.isInteger(number) ? String(number) : number.toFixed(2);
}

// " · وفّرت X ج.م" for the free units of a gift offer on one size (or "").
export function giftSavedText(offer, variant) {
  const value = Number(offer?.freeQty) * Number(variant?.price);
  return value > 0 ? ` · وفّرت ${formatPounds(value)} ج.م` : "";
}
