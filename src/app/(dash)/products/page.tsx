import { DemoBanner, PageIntro } from "@/components/blocks";
import { RunButton } from "@/components/rules";
import { ProductsTable } from "@/components/products-table";
import { formatDiscountShare, openCompareAtRows } from "@/lib/product-tags";
import { getProductsTab } from "@/lib/queries";
import { dateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const data = await getProductsTab();
  const r = data.rules;
  const snap = data.snapshot;
  const open = openCompareAtRows(snap?.rows ?? []);
  const share = snap?.share;
  return (
    <div>
      <PageIntro
        title="Products"
        lede={`Products that still need a compare-at added or raised, refreshed every morning around 7 AM PT. ${r.compareAt30Sales}+ sale or ${r.compareAt30Clicks}+ clicks: 30% compare-at. ${r.compareAt50Sales}+ sales: 50%. Highest tier wins. The share of active products with a compare-at should stay between ${r.capMinPct}% and ${r.capMaxPct}%; if it falls under ${r.capMinPct}%, the tab also lists top non-discounted performers to add a 30% compare-at until about ${Math.round((r.capMinPct + r.capMaxPct) / 2)}%. Products that already have an equal or higher compare-at are omitted. Recommendation only: nothing is written to Shopify from here.`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <RunButton url="/api/products/refresh" label="Refresh now" busyLabel="Refreshing…" />
        {share ? (
          <p className="text-sm font-medium" data-testid="discount-share">
            {formatDiscountShare(share)}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground" data-testid="last-refreshed">
          {snap ? `Last refreshed ${dateTime(snap.at)} PT (${snap.trigger === "daily" ? "daily 7 AM job" : snap.trigger === "manual" ? "manual refresh" : "first view"}). ` : "Not refreshed yet. "}
          {snap ? `${open.length} of ${snap.activeProducts} active products need a compare-at change.` : ""}
          {snap?.adsStart ? ` Lifetime = since ${snap.adsStart} (all Google Ads history available).` : ""}
        </p>
      </div>
      {share?.band === "high" ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 ring-1 ring-amber-200" data-testid="discount-share-flag">
          Discounted share is above {share.max}%. Review whether some compare-ats should come off so the catalog stays in the {share.min}–{share.max}% band.
        </p>
      ) : null}
      {share?.band === "low" ? (
        <p className="mb-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-950 ring-1 ring-sky-200" data-testid="discount-share-low">
          Discounted share is under {share.min}%. The list below includes top non-discounted performers (sales, then clicks) to add a 30% compare-at until about {share.target}%. REMOVE and ZOMBIE products are skipped.
        </p>
      ) : null}
      <details className="mb-4 text-xs text-muted-foreground">
        <summary className="cursor-pointer">How it is calculated</summary>
        <ul className="mt-1 list-disc pl-5">
          <li>Sales: lifetime Shopify orders with a paid line after refunds. Test, voided and free orders do not count. Clicks: lifetime Google Ads clicks matched by offer ID.</li>
          <li>Selling price is the lowest-priced variant. Display 30% off means compare-at = price / 0.70; 50% off means price / 0.50. Rounded up to the next .99.</li>
          <li>A product is listed only when its current compare-at is missing or lower than the recommendation. The sale price is not changed.</li>
          <li>The header metric is the share of ACTIVE products with a compare-at above the selling price. The target band is {r.capMinPct}–{r.capMaxPct}%. This job does not write prices to Shopify.</li>
          <li>Only ACTIVE products are checked.</li>
        </ul>
      </details>
      <ProductsTable rows={snap?.rows ?? []} />
    </div>
  );
}
