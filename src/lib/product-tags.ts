import { compareAtFor, sellingPriceOf, spendPctOfPrice } from "@/lib/product-rules";
import type { RuleSettings } from "@/lib/rule-settings";

export type AdTag = "REMOVE" | "IMPROVE" | "ZOMBIE";

export type TagInput = {
  status: string;
  /** Lifetime Google Ads spend. */
  spend: number;
  /** Lifetime Shopify sales (orders with a paid, non-refunded line). */
  sales: number;
  /** Lifetime net revenue (after refunds). */
  netRevenue: number;
  /** Lowest-priced variant. */
  price: number | null;
  /** Days since the first day with impressions or spend (from the 90-day history). */
  adDays: number;
};

export type TagResult = { tag: AdTag | null; reason: string | null; action: string | null };

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

/**
 * One tag per product. Precedence REMOVE > ZOMBIE > IMPROVE. Only ACTIVE products are tagged.
 * REMOVE: spend >= 35% of price with no sale, or ROAS under 2 after at least one sale.
 * ZOMBIE: advertised 60+ days, lifetime spend under $10, no sale.
 * IMPROVE: spend >= 25% (and under 35%) of price with no sale.
 */
export function adTagFor(input: TagInput, rules: RuleSettings): TagResult {
  const none: TagResult = { tag: null, reason: null, action: null };
  if (input.status.toUpperCase() !== "ACTIVE") return none;
  const pct = spendPctOfPrice(input.spend, input.price);
  if (input.sales === 0) {
    if (pct != null && input.price != null && pct >= rules.removeSpendPct) {
      return {
        tag: "REMOVE",
        action: "Archive",
        reason: `${money(input.spend)} spend = ${pct.toFixed(0)}% of ${money(input.price)}, 0 sales`,
      };
    }
    if (input.adDays >= rules.zombieDays && input.spend < rules.zombieMaxSpend) {
      return {
        tag: "ZOMBIE",
        action: "Archive",
        reason: `Advertised ${input.adDays} days, ${money(input.spend)} spend (under ${money(rules.zombieMaxSpend)}), 0 sales`,
      };
    }
    if (pct != null && input.price != null && pct >= rules.improveSpendPct) {
      return {
        tag: "IMPROVE",
        action: "Better image, lower price or discount",
        reason: `${money(input.spend)} spend = ${pct.toFixed(0)}% of ${money(input.price)}, 0 sales`,
      };
    }
    return none;
  }
  if (input.spend > 0) {
    const roas = input.netRevenue / input.spend;
    if (roas < rules.archiveRoasBelow) {
      return {
        tag: "REMOVE",
        action: "Archive",
        reason: `ROAS ${roas.toFixed(2)} (under ${rules.archiveRoasBelow}) after ${input.sales} sale${input.sales === 1 ? "" : "s"}: ${money(input.netRevenue)} net on ${money(input.spend)} spend`,
      };
    }
  }
  return none;
}

export type CompareAtRule = "sales_50" | "sale_30" | "clicks_30";

export const COMPARE_AT_RULE_LABELS: Record<CompareAtRule, string> = {
  sales_50: "50% via sales",
  sale_30: "30% via sale",
  clicks_30: "30% via clicks",
};

export type CompareAtInput = {
  id: string;
  title: string;
  status: string;
  variants: { price: number; compareAtPrice: number | null }[];
  sales: number;
  clicks: number;
  spend: number;
};

export type CompareAtRow = {
  id: string;
  title: string;
  price: number;
  priceMax: number | null;
  currentCompareAt: number | null;
  recommendedCompareAt: number;
  discountPct: 30 | 50;
  rule: CompareAtRule;
  reason: string;
  sales: number;
  clicks: number;
  spend: number;
  alreadySet: boolean;
};

/** Products whose current compare-at is missing or still below the recommendation. */
export function openCompareAtRows(rows: CompareAtRow[]): CompareAtRow[] {
  return rows.filter((row) => !row.alreadySet);
}


/**
 * Compare-at recommendation. Highest tier wins: 5+ sales is 50%, else 1+ sale is 30%, else 8+ clicks is 30%.
 * Display discount 30% means compare_at = price / 0.70, 50% means price / 0.50, rounded up to .99.
 * Only ACTIVE products. Uses the lowest-priced variant. Returns null when no rule fires.
 */
export function compareAtRecommendation(input: CompareAtInput, rules: RuleSettings): CompareAtRow | null {
  if (input.status.toUpperCase() !== "ACTIVE") return null;
  const { min, max } = sellingPriceOf(input.variants);
  if (min == null) return null;
  let rule: CompareAtRule | null = null;
  let reason = "";
  if (input.sales >= rules.compareAt50Sales) {
    rule = "sales_50";
    reason = `${input.sales} sales (rule: ${rules.compareAt50Sales}+)`;
  } else if (input.sales >= rules.compareAt30Sales) {
    rule = "sale_30";
    reason = `${input.sales} sale${input.sales === 1 ? "" : "s"} (rule: ${rules.compareAt30Sales}+)`;
  } else if (input.clicks >= rules.compareAt30Clicks) {
    rule = "clicks_30";
    reason = `${input.clicks} clicks (rule: ${rules.compareAt30Clicks}+)`;
  }
  if (!rule) return null;
  const discountPct = rule === "sales_50" ? 50 : 30;
  const recommended = compareAtFor(min, discountPct);
  const lowest = input.variants.find((v) => v.price === min) ?? input.variants[0];
  const current = lowest?.compareAtPrice != null && lowest.compareAtPrice > min ? lowest.compareAtPrice : null;
  return {
    id: input.id,
    title: input.title,
    price: min,
    priceMax: max,
    currentCompareAt: current,
    recommendedCompareAt: recommended,
    discountPct,
    rule,
    reason,
    sales: input.sales,
    clicks: input.clicks,
    spend: input.spend,
    alreadySet: current != null && current >= recommended,
  };
}
