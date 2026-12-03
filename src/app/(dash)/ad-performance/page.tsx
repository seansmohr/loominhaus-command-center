import { DemoBanner, Direction, Metric, NotConnected, PageIntro } from "@/components/blocks";
import { TrendChart } from "@/components/charts";
import { getPerformance } from "@/lib/queries";
import { usd, roasText, roasTone } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdPerformancePage() {
  const data = await getPerformance();
  return (
    <div>
      <PageIntro title="Ad Performance" lede="Revenue, ad spend, and blended ROAS from the latest snapshot. Platform ROAS uses Google conversion value. Sync at least every 30 minutes so Explorer quota stays intact." />
      <DemoBanner visibility={data.visibility} />
      {data.visibility !== "demo" && data.google.mode === "unconfigured" ? (
        <NotConnected title="No live Ads account" detail="Connect a service account to pull campaign totals. Until then this page stays empty rather than inventing a ROAS." />
      ) : null}
      {data.stores.map((store) => (
        <section key={store.id} className="mb-6">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="text-lg font-medium">{store.name}</h2>
            <Direction value={store.direction} />
          </div>
          <div className="grid gap-2 md:grid-cols-4">
            <Metric label="Today revenue" value={usd(store.today.revenue)} />
            <Metric label="Today spend" value={usd(store.today.adSpend)} />
            <Metric label="Today blended ROAS" value={roasText(store.today.roas)} hint="Store revenue / spend" tone={roasTone(store.today.roas)} />
            <Metric label="30-day platform ROAS" value={roasText(store.d30.platformRoas)} hint="Ads conversion value / spend" tone={roasTone(store.d30.platformRoas)} />
          </div>
          <div className="mt-4">
            <TrendChart
              data={store.days}
              lines={[
                { key: "revenue", name: "Revenue", color: "#60a5fa" },
                { key: "adSpend", name: "Ad spend", color: "#fbbf24" },
              ]}
            />
          </div>
        </section>
      ))}
    </div>
  );
}
