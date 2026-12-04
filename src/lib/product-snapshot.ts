import { prisma } from "@/lib/db";
import { storeToday } from "@/lib/google-ads-core";
import { compareAtRecommendation, discountShare, shareFillRows, type CompareAtRow, type DiscountShare } from "@/lib/product-tags";
import { getRuleSettings, loadRuleInputs } from "@/lib/product-rules-run";
import { runSync } from "@/lib/sync";
import { runCollectionSort } from "@/lib/collection-sort";

export const SNAPSHOT_HOUR_PT = 7;
const KEY = "productsSnapshot";
const ZONE = "America/Los_Angeles";

export type ProductsSnapshot = {
  at: string;
  /** PT calendar date of the snapshot. */
  day: string;
  trigger: "daily" | "manual" | "first_view";
  activeProducts: number;
  adsStart: string | null;
  /** Share of ACTIVE products with a compare-at above the selling price. */
  share?: DiscountShare;
  rows: CompareAtRow[];
};

export async function buildProductsSnapshot(storeId: string, trigger: ProductsSnapshot["trigger"]): Promise<ProductsSnapshot> {
  const rules = await getRuleSettings();
  const { inputs, adsStart } = await loadRuleInputs(storeId);
  const shareInputs = inputs.map((row) => ({
    ...row.input,
    netRevenue: row.input.netRevenue,
    adDays: row.advertisedDays,
  }));
  const ruleRows = shareInputs
    .map((input) => compareAtRecommendation(input, rules))
    .filter((row): row is CompareAtRow => row != null);
  const fillRows = shareFillRows(shareInputs, ruleRows, rules);
  const rows = [...ruleRows, ...fillRows].sort(
    (a, b) => Number(a.alreadySet) - Number(b.alreadySet) || b.discountPct - a.discountPct || b.sales - a.sales || b.clicks - a.clicks,
  );
  const share = discountShare(shareInputs, rules);
  const snapshot: ProductsSnapshot = {
    at: new Date().toISOString(),
    day: storeToday(ZONE),
    trigger,
    activeProducts: share.active,
    adsStart,
    share,
    rows,
  };
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: snapshot }, update: { value: snapshot } });
  return snapshot;
}

export async function readProductsSnapshot(): Promise<ProductsSnapshot | null> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  return (row?.value ?? null) as ProductsSnapshot | null;
}

function ptHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", hour12: false }).format(now)) % 24;
}

/** True once it is 7 AM PT or later and no snapshot exists for today's PT date. */
export function snapshotDue(last: ProductsSnapshot | null, now = new Date()): boolean {
  if (ptHour(now) < SNAPSHOT_HOUR_PT) return false;
  return !last || last.day !== storeToday(ZONE, now);
}

/** Daily job: refresh Shopify and Ads data, then take the snapshot. */
export async function runDailySnapshot(trigger: "daily" | "manual" = "daily") {
  await runSync("cron").catch((error) => console.error("Pre-snapshot sync failed", error));
  const stores = await prisma.store.findMany({ select: { id: true } });
  let last: ProductsSnapshot | null = null;
  for (const store of stores) last = await buildProductsSnapshot(store.id, trigger);
  // Keep discounted products first in every collection after the daily compare-at snapshot.
  await runCollectionSort("daily").catch((error) => console.error("Collection sort after products snapshot failed", error));
  return last;
}

export async function maybeRunDailySnapshot() {
  const last = await readProductsSnapshot();
  if (!snapshotDue(last)) return null;
  return runDailySnapshot("daily");
}
