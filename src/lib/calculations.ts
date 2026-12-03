export type Direction = "up" | "down" | "flat" | "unknown";

export function roas(conversionValue: number, spend: number): number | null {
  if (!Number.isFinite(conversionValue) || !Number.isFinite(spend) || spend <= 0) {
    return null;
  }
  return conversionValue / spend;
}

/** Compares a recent ROAS with a longer baseline. Default band is ±5%. */
export function roasDirection(
  recent: number | null,
  baseline: number | null,
  threshold = 0.05,
): Direction {
  if (recent == null || baseline == null || baseline === 0) return "unknown";
  const delta = (recent - baseline) / Math.abs(baseline);
  if (delta > threshold) return "up";
  if (delta < -threshold) return "down";
  return "flat";
}

export function cpc(spend: number, clicks: number): number | null {
  if (!Number.isFinite(spend) || !Number.isFinite(clicks) || clicks <= 0) return null;
  return spend / clicks;
}

export function ctr(clicks: number, impressions: number): number | null {
  if (!Number.isFinite(clicks) || !Number.isFinite(impressions) || impressions <= 0) {
    return null;
  }
  return clicks / impressions;
}

/** Landed cost as a percent of sale price. 35 means 35%. */
export function cogsPercent(landedCost: number, salePrice: number): number | null {
  if (!Number.isFinite(landedCost) || !Number.isFinite(salePrice) || salePrice <= 0) {
    return null;
  }
  return (landedCost / salePrice) * 100;
}

/**
 * Price that lands COGS at the target percent, rounded up to a .99 charm
 * price so the result is never under the target.
 */
export function suggestPrice(landedCost: number, targetPercent = 35): number | null {
  if (!Number.isFinite(landedCost) || landedCost <= 0) return null;
  if (!Number.isFinite(targetPercent) || targetPercent <= 0 || targetPercent >= 100) {
    return null;
  }
  const raw = landedCost / (targetPercent / 100);
  const dollars = Math.ceil(raw - 1e-9);
  const charm = Math.round((dollars - 0.01) * 100) / 100;
  const price = charm + 1e-9 >= raw ? charm : Math.round((dollars + 0.99) * 100) / 100;
  return Math.round(price * 100) / 100;
}

export function paymentFees(
  revenue: number,
  orderCount: number,
  rate: number,
  fixed: number,
): number {
  return revenue * rate + orderCount * fixed;
}

export function profitFigures(input: {
  revenue: number;
  cogs: number;
  adSpend: number;
  fees: number;
  refunds: number;
}) {
  const profit = input.revenue - input.cogs - input.adSpend - input.fees - input.refunds;
  const margin = input.revenue > 0 ? profit / input.revenue : null;
  return { ...input, profit, margin };
}

export function daysLive(publishedAt: Date | null, now: Date): number | null {
  if (!publishedAt) return null;
  return (now.getTime() - publishedAt.getTime()) / 86_400_000;
}

export function isZombie(input: {
  status: string;
  publishedAt: Date | null;
  spend30: number;
  impressions30: number;
  now: Date;
  minLiveDays: number;
  maxSpend: number;
  maxImpressions: number;
}): boolean {
  if (input.status.toUpperCase() !== "ACTIVE") return false;
  const live = daysLive(input.publishedAt, input.now);
  if (live == null || live < input.minLiveDays) return false;
  return input.spend30 <= input.maxSpend && input.impressions30 <= input.maxImpressions;
}

export type ProductFlag = "spend_without_sales" | "dropping_roas" | "high_cpc" | "improve";

export type ProductCheckThresholds = {
  minSpendWithoutSales: number;
  roasDropPercent: number;
  maxCpc: number;
  minClicks: number;
  minSpend: number;
  improveRoasBelow: number;
};

export function productCheckFlags(
  input: {
    spend30: number;
    conversionValue30: number;
    clicks30: number;
    roas7: number | null;
    roas30: number | null;
    cpc30: number | null;
  },
  thresholds: ProductCheckThresholds,
): ProductFlag[] {
  const flags: ProductFlag[] = [];
  if (input.spend30 >= thresholds.minSpendWithoutSales && input.conversionValue30 <= 0) {
    flags.push("spend_without_sales");
  }
  if (
    input.roas7 != null &&
    input.roas30 != null &&
    input.roas30 > 0 &&
    input.spend30 >= thresholds.minSpend &&
    input.roas7 < input.roas30 * (1 - thresholds.roasDropPercent / 100)
  ) {
    flags.push("dropping_roas");
  }
  if (
    input.cpc30 != null &&
    input.cpc30 > thresholds.maxCpc &&
    input.clicks30 >= thresholds.minClicks
  ) {
    flags.push("high_cpc");
  }
  if (
    input.conversionValue30 > 0 &&
    input.roas30 != null &&
    input.roas30 < thresholds.improveRoasBelow &&
    input.spend30 >= thresholds.minSpend &&
    !flags.includes("spend_without_sales")
  ) {
    flags.push("improve");
  }
  return flags;
}

export function winningCategories(
  rows: { category: string; spend: number; conversionValue: number }[],
  minSpend: number,
) {
  const map = new Map<string, { spend: number; conversionValue: number }>();
  for (const row of rows) {
    const current = map.get(row.category) ?? { spend: 0, conversionValue: 0 };
    current.spend += row.spend;
    current.conversionValue += row.conversionValue;
    map.set(row.category, current);
  }
  return [...map.entries()]
    .map(([category, value]) => ({
      category,
      spend: value.spend,
      conversionValue: value.conversionValue,
      roas: roas(value.conversionValue, value.spend),
    }))
    .filter((row) => row.spend >= minSpend && row.roas != null)
    .sort((a, b) => (b.roas ?? 0) - (a.roas ?? 0));
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
