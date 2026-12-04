import { DemoBanner, PageIntro } from "@/components/blocks";
import { RunButton } from "@/components/rules";
import { ProductsTable } from "@/components/products-table";
import { openCompareAtRows } from "@/lib/product-tags";
import { getProductsTab } from "@/lib/queries";
import { dateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const data = await getProductsTab();
  const r = data.rules;
  const snap = data.snapshot;
  const open = openCompareAtRows(snap?.rows ?? []);
  return (
    <div>
      <PageIntro
        title="Products"
        lede={`Products that still need a compare-at added or raised, refreshed every morning around 7 AM PT. ${r.compareAt30Sales}+ sale or ${r.compareAt30Clicks}+ clicks: 30% compare-at. ${r.compareAt50Sales}+ sales: 50%. Highest tier wins. Products that already have an equal or higher compare-at are omitted. Recommendation only: nothing is written to Shopify from here.`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <RunButton url="/api/products/refresh" label="Refresh now" busyLabel="Refreshing…" />
        <p className="text-xs text-muted-foreground" data-testid="last-refreshed">
          {snap ? `Last refreshed ${dateTime(snap.at)} PT (${snap.trigger === "daily" ? "daily 7 AM job" : snap.trigger === "manual" ? "manual refresh" : "first view"}). ` : "Not refreshed yet. "}
          {snap ? `${open.length} of ${snap.activeProducts} active products need a compare-at change.` : ""}
          {snap?.adsStart ? ` Lifetime = since ${snap.adsStart} (all Google Ads history available).` : ""}
        </p>
      </div>
      <details className="mb-4 text-xs text-muted-foreground">
        <summary className="cursor-pointer">How it is calculated</summary>
        <ul className="mt-1 list-disc pl-5">
          <li>Sales: lifetime Shopify orders with a paid line after refunds. Test, voided and free orders do not count. Clicks: lifetime Google Ads clicks matched by offer ID.</li>
          <li>Selling price is the lowest-priced variant. Display 30% off means compare-at = price / 0.70; 50% off means price / 0.50. Rounded up to the next .99.</li>
          <li>A product is listed only when its current compare-at is missing or lower than the recommendation. The sale price is not changed.</li>
          <li>Only ACTIVE products are checked.</li>
        </ul>
      </details>
      <ProductsTable rows={snap?.rows ?? []} />
    </div>
  );
}
