function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Compute Selling Price from Purchase/Cost Price + margin % (e.g. 190 + 10% = 209). */
export function applyMarkupFromCost(purchaseRupees: number, marginPercent: number): number {
  const safeCost = Math.max(0, Number(purchaseRupees || 0));
  const pct = Number.isFinite(marginPercent) ? marginPercent : 0;
  return Math.max(0, round2(safeCost * (1 + pct / 100)));
}

/** Adjust an existing Selling Price by +/- percentage (e.g. 200 + 5% = 210, 200 - 10% = 180). */
export function applyPercentAdjustment(currentPriceRupees: number, deltaPercent: number): number {
  const safePrice = Math.max(0, Number(currentPriceRupees || 0));
  const pct = Number.isFinite(deltaPercent) ? deltaPercent : 0;
  return Math.max(0, round2(safePrice * (1 + pct / 100)));
}

/** Compute markup percentage over Purchase/Cost Price (e.g. cost 190, sell 228 -> 20). */
export function computeMarginPercent(purchaseRupees: number, sellingRupees: number): number {
  const cost = Number(purchaseRupees || 0);
  const sell = Number(sellingRupees || 0);
  if (cost <= 0) return 0;
  return Math.round(((sell - cost) / cost) * 1000) / 10;
}
