import { DemoBanner, Metric, PageIntro } from "@/components/blocks";
import { DateRangePicker } from "@/components/date-range-picker";
import { TrendChart } from "@/components/charts";
import { getOverview } from "@/lib/queries";
import { parseDateRangeParams } from "@/lib/date-range";
import { usd, roasText, roasTone, dateTime, pct, eventsText } from "@/lib/format";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = parseDateRangeParams(await searchParams);
  const data = await getOverview(params);
  return (
    <div>
      <PageIntro
        title="Overview"
        lede="Every store on one page. LoominHaus is the only store wired up, and the list is ready for another. Pick a date window to recalculate revenue, orders, spend, conversion value, ROAS, and profit."
      />
      <DemoBanner visibility={data.visibility} />
      <DateRangePicker
        preset={data.range.preset}
        start={data.range.start}
        end={data.range.end}
        today={data.today}
        minDate={data.minDate}
      />
      {data.cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stores yet. Add one in Admin after the live credentials are connected.</p>
      ) : (
        <div className="grid gap-4">
          {data.cards.map((store) => (
            <section key={store.id} className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-lg font-medium">{store.name}</h2>
                  <p className="text-xs text-muted-foreground">
                    {store.domain} · {store.myshopifyDomain} · {store.country} {store.currency} · {data.range.label}
                  </p>
                </div>
                <Link href="/stores" className="text-xs text-muted-foreground hover:text-foreground">
                  {store.products} products · {store.openIssues} open issues
                </Link>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
                <Metric label="Revenue" value={usd(store.totals.revenue)} hint="Net of refunds" />
                <Metric label="Orders" value={String(store.totals.orders)} />
                <Metric label="Ad spend" value={usd(store.totals.adSpend)} />
                <Metric label="Conversion value" value={usd(store.totals.platformConversionValue)} hint="Google Ads" />
                <Metric label="Blended ROAS" value={roasText(store.totals.roas)} hint="Net revenue / spend" tone={roasTone(store.totals.roas)} />
                <Metric label="Platform ROAS" value={roasText(store.totals.platformRoas)} hint="Conversion value / spend" tone={roasTone(store.totals.platformRoas)} />
                <Metric label="Profit" value={usd(store.totals.profit)} />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
                <Metric label="Average CPC" value={store.totals.cpc == null ? "—" : usd(store.totals.cpc)} hint="Spend / clicks" />
                <Metric label="Clicks" value={store.totals.clicks.toLocaleString("en-US")} />
                <Metric label="Impressions" value={store.totals.impressions.toLocaleString("en-US")} />
                <Metric
                  label="Break-even ROAS"
                  value={store.totals.breakEvenRoas == null ? "—" : store.totals.breakEvenRoas.toFixed(2)}
                  hint={store.totals.breakEvenRoas == null ? "Needs COGS in this window" : `Revenue / (revenue - COGS). Blended ${roasText(store.totals.roas)}`}
                />
                <Metric label="Profit %" value={store.totals.profitPct == null ? "—" : `${store.totals.profitPct.toFixed(1)}%`} hint="Profit / net revenue" />
                <Metric
                  label="Add to cart"
                  value={eventsText(store.totals.atc)}
                  hint="WeTracked add-to-cart events attributed to ads, not all store traffic"
                />
                <Metric
                  label="ATC rate"
                  value={store.totals.atcRate == null ? "—" : pct(store.totals.atcRate * 100)}
                  hint="Ad-attributed add to cart / clicks"
                />
                <Metric
                  label="Checkout rate"
                  value={store.totals.checkoutRate == null ? "—" : pct(store.totals.checkoutRate * 100)}
                  hint="Ad-attributed WeTracked begin checkout / clicks"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm text-muted-foreground">
                <p>
                  Fulfilz balance {data.fulfilz ? usd(data.fulfilz.balance) : "—"}
                  {data.fulfilz ? ` · last Fulfilz sync ${dateTime(data.fulfilz.capturedAt)} PT` : " · no Fulfilz import yet. Manual entry and CSV still work on the COGS tab."}
                </p>
                <Link href="/tracking" className="hover:text-foreground">
                  Customer Service open items {data.cs.openItems}
                  {data.cs.latest ? ` · rundown ${data.cs.latest.date}` : ""}
                </Link>
              </div>
              <div className="mt-4">
                <TrendChart
                  data={store.days}
                  lines={[
                    { key: "revenue", name: "Revenue", color: "#60a5fa" },
                    { key: "adSpend", name: "Ad spend", color: "#fbbf24" },
                    { key: "profit", name: "Profit", color: "#34d399" },
                  ]}
                />
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
