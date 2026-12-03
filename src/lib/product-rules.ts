import { round2 } from "@/lib/calculations";
import type { RuleSettings } from "@/lib/rule-settings";

export type RuleKey = "compare_at_30" | "compare_at_50" | "improve" | "remove" | "archive_low_roas";

export const RULE_LABELS: Record<RuleKey, string> = {
  compare_at_30: "Add 30% compare-at",
  compare_at_50: "Add 50% compare-at",
  improve: "IMPROVE (image, price or discount)",
  remove: "REMOVE (archive)",
  archive_low_roas: "ROAS under 2 after a sale (archive)",
};

export type RuleVariant = {
  id: string;
  shopifyVariantId: string;
  title: string;
  price: number;
  compareAtPrice: number | null;
  landedCost: number | null;
};

export type RuleInput = {
  id: string;
  title: string;
  status: string;
  variants: RuleVariant[];
  /** Lifetime (since launch) Google Ads figures. */
  spend: number;
  clicks: number;
  impressions: number;
  /** Shopify orders with a paid, non-refunded line for this product. */
  sales: number;
  units: number;
  netRevenue: number;
  cogs: number;
};

export type RuleEvaluation = {
  id: string;
  title: string;
  status: string;
  sellingPrice: number | null;
  priceMax: number | null;
  spendPct: number | null;
  roas: number | null;
  breakEvenRoas: number | null;
  profitable: boolean;
  discountPct: number | null;
  hasCompareAt: boolean;
  rule: RuleKey | null;
  proposed: string | null;
  current: string | null;
  reasoning: string;
  compareAt: { variantId: string; shopifyVariantId: string; title: string; price: number; compareAt: number }[];
  spend: number;
  clicks: number;
  sales: number;
  netRevenue: number;
};

/** Smallest N.99 at or above value. */
export function roundUpTo99(value: number): number {
  const whole = Math.ceil(value - 0.99 - 1e-9);
  return round2(Math.max(0, whole) + 0.99);
}

export function compareAtFor(price: number, discountPct: number): number {
  return roundUpTo99(price / (1 - discountPct / 100));
}

export function sellingPriceOf(variants: { price: number }[]): { min: number | null; max: number | null } {
  const prices = variants.map((v) => v.price).filter((p) => Number.isFinite(p) && p > 0);
  if (!prices.length) return { min: null, max: null };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export function spendPctOfPrice(spend: number, price: number | null): number | null {
  if (price == null || price <= 0) return null;
  return (spend / price) * 100;
}

export function discountPctOf(price: number, compareAt: number | null): number | null {
  if (compareAt == null || !(compareAt > price) || price <= 0) return null;
  return ((compareAt - price) / compareAt) * 100;
}

/** BER = revenue / (revenue - COGS): the minimum ROAS that still covers product cost. */
export function breakEvenRoas(revenue: number, cogs: number): number | null {
  if (!(revenue > 0) || !(cogs >= 0) || revenue - cogs <= 0) return null;
  return revenue / (revenue - cogs);
}

function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

export function evaluateProduct(input: RuleInput, rules: RuleSettings): RuleEvaluation {
  const { min, max } = sellingPriceOf(input.variants);
  const lowest = input.variants.find((v) => v.price === min) ?? input.variants[0];
  const spendPct = spendPctOfPrice(input.spend, min);
  const roas = input.spend > 0 ? input.netRevenue / input.spend : null;
  let ber: number | null = null;
  if (input.cogs > 0 && input.netRevenue > 0) ber = breakEvenRoas(input.netRevenue, input.cogs);
  else if (lowest?.landedCost != null && min != null) ber = breakEvenRoas(min, lowest.landedCost);
  const profitable = roas != null && ber != null && roas > ber;
  const discountPct = lowest ? discountPctOf(lowest.price, lowest.compareAtPrice) : null;
  const hasCompareAt = input.variants.some((v) => v.compareAtPrice != null && v.compareAtPrice > v.price);
  const base: RuleEvaluation = {
    id: input.id,
    title: input.title,
    status: input.status,
    sellingPrice: min,
    priceMax: max,
    spendPct,
    roas,
    breakEvenRoas: ber,
    profitable,
    discountPct,
    hasCompareAt,
    rule: null,
    proposed: null,
    current: null,
    reasoning: "",
    compareAt: [],
    spend: input.spend,
    clicks: input.clicks,
    sales: input.sales,
    netRevenue: input.netRevenue,
  };
  const facts = `Since launch: ${usd(input.spend)} spend, ${input.clicks} clicks, ${input.sales} sale${input.sales === 1 ? "" : "s"}, ${usd(input.netRevenue)} net revenue${roas == null ? "" : `, ROAS ${roas.toFixed(2)}`}. Selling price ${min == null ? "—" : usd(min)}${spendPct == null ? "" : `, spend is ${spendPct.toFixed(1)}% of it`}.`;
  if (input.status.toUpperCase() !== "ACTIVE") {
    return { ...base, reasoning: `${input.status} product, so the daily rules skip it. ${facts}` };
  }
  if (min == null) return { ...base, reasoning: `No price on any variant. ${facts}` };
  if (profitable) {
    return {
      ...base,
      reasoning: `Profitable: ROAS ${roas!.toFixed(2)} is above break-even ${ber!.toFixed(2)}, so no change is suggested. ${facts}`,
    };
  }
  const compareAtSuggestion = (pct: number): RuleEvaluation | null => {
    if (discountPct != null && discountPct >= pct - 0.5) return null;
    const compareAt = input.variants
      .filter((v) => v.price > 0)
      .map((v) => ({ variantId: v.id, shopifyVariantId: v.shopifyVariantId, title: v.title, price: v.price, compareAt: compareAtFor(v.price, pct) }));
    const first = compareAt.find((v) => v.price === min) ?? compareAt[0];
    return {
      ...base,
      rule: pct >= 50 ? "compare_at_50" : "compare_at_30",
      compareAt,
      current: lowest.compareAtPrice ? `Compare-at ${usd(lowest.compareAtPrice)} (${(discountPct ?? 0).toFixed(1)}% off)` : "No compare-at",
      proposed: `Compare-at ${usd(first.compareAt)} on ${usd(first.price)} (${pct}% off = price / ${(1 - pct / 100).toFixed(1)})${compareAt.length > 1 ? `, ${compareAt.length} variants` : ""}`,
      reasoning: "",
    };
  };
  if (input.sales === 0) {
    if (spendPct != null && spendPct >= rules.removeSpendPct) {
      return {
        ...base,
        rule: "remove",
        current: input.status,
        proposed: "Archive",
        reasoning: `REMOVE: no sale and spend is ${spendPct.toFixed(1)}% of the selling price (rule: ${rules.removeSpendPct}%). ${facts}`,
      };
    }
    if (spendPct != null && spendPct >= rules.improveSpendPct) {
      return {
        ...base,
        rule: "improve",
        current: input.status,
        proposed: "Better main image, a lower price, or a discount. Keep the title.",
        reasoning: `IMPROVE: no sale and spend is ${spendPct.toFixed(1)}% of the selling price (rule: ${rules.improveSpendPct}%, archive at ${rules.removeSpendPct}%). Never change the title for this rule. ${facts}`,
      };
    }
    if (input.clicks >= rules.compareAt30Clicks) {
      const s = compareAtSuggestion(30);
      if (s) return { ...s, reasoning: `${input.clicks} clicks (rule: ${rules.compareAt30Clicks}) with no sale yet, so add a 30% compare-at. ${facts}` };
      return { ...base, reasoning: `Qualifies for a 30% compare-at (${input.clicks} clicks) and already shows ${discountPct!.toFixed(1)}% off. ${facts}` };
    }
    return { ...base, reasoning: `No rule fires yet. ${facts}` };
  }
  if (roas != null && roas < rules.archiveRoasBelow) {
    return {
      ...base,
      rule: "archive_low_roas",
      current: input.status,
      proposed: "Archive",
      reasoning: `ROAS ${roas.toFixed(2)} is under ${rules.archiveRoasBelow} after ${input.sales} sale${input.sales === 1 ? "" : "s"}${ber == null ? "" : ` and under break-even ${ber.toFixed(2)}`}. ${facts}`,
    };
  }
  const pct = input.sales >= rules.compareAt50Sales ? 50 : 30;
  const s = compareAtSuggestion(pct);
  if (s) {
    return {
      ...s,
      reasoning: `${input.sales} sale${input.sales === 1 ? "" : "s"} (rule: ${pct === 50 ? rules.compareAt50Sales : rules.compareAt30Sales}), so add a ${pct}% compare-at. ${facts}`,
    };
  }
  return { ...base, reasoning: `Qualifies for a ${pct}% compare-at and already shows ${discountPct!.toFixed(1)}% off. ${facts}` };
}

export function compareAtShare(products: { status: string; variants: { price: number; compareAtPrice: number | null }[] }[]) {
  const active = products.filter((p) => p.status.toUpperCase() === "ACTIVE");
  const withCompareAt = active.filter((p) => p.variants.some((v) => v.compareAtPrice != null && v.compareAtPrice > v.price));
  const pct = active.length ? (withCompareAt.length / active.length) * 100 : null;
  return { active: active.length, withCompareAt: withCompareAt.length, pct };
}

export function isZombieProduct(
  input: { status: string; advertisedDays: number; spend: number; sales: number },
  rules: RuleSettings,
): boolean {
  return (
    input.status.toUpperCase() === "ACTIVE" &&
    input.advertisedDays >= rules.zombieDays &&
    input.spend < rules.zombieMaxSpend &&
    input.sales === 0
  );
}
