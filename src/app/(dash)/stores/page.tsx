import { DemoBanner, Metric, PageIntro, RoasCell } from "@/components/blocks";
import { TrendChart } from "@/components/charts";
import { getStoreDetail } from "@/lib/queries";
import { usd, roasText, roasTone } from "@/lib/format";
import { integrationSummary } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function StoresPage() {
  const data = await getStoreDetail();
  const connections = integrationSummary();
  return (
    <div>
      <PageIntro title="Stores" lede="A deep dive for each store: catalog, orders, the 30-day revenue line, and which systems are actually connected." />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-4 grid gap-2 text-sm md:grid-cols-2 xl:grid-cols-4">
        <Connection name="Shopify" ok={connections.shopify.connected} detail={connections.shopify.mode} />
        <Connection name="Google Ads" ok={connections.googleAds.mode !== "unconfigured"} detail={connections.googleAds.mode} />
        <Connection name="Maps" ok={connections.maps} detail={connections.maps ? "key set" : "not connected"} />
        <Connection name="Fulfilz" ok={connections.fulfilz} detail={connections.fulfilz ? "key set" : "CSV fallback"} />
      </div>
      <div className="space-y-6">
        {data.stores.map((store) => (
          <section key={store.id} className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <h2 className="text-lg font-medium">{store.name}</h2>
            <p className="text-xs text-muted-foreground">{store.myshopifyDomain} · {store.timezone} · {store.currency}</p>
            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
              <Metric label="Active products" value={String(store.activeCount)} hint={`${store.productCount} total`} />
              <Metric label="Orders in view" value={String(store.orderCount)} hint={`${store.fulfilled} fulfilled`} />
              <Metric label="Open issues" value={String(store.openIssues)} />
              <Metric label="Top ROAS" value={roasText(store.top[0]?.roas ?? null)} hint={store.top[0]?.title} tone={roasTone(store.top[0]?.roas ?? null)} />
            </div>
            <div className="mt-4">
              <TrendChart data={store.days} lines={[{ key: "revenue", name: "Revenue", color: "#60a5fa" }]} />
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {store.top.map((row) => (
                <li key={row.title} className="flex justify-between gap-3">
                  <span>{row.title}</span>
                  <span className="flex items-center gap-2 font-mono text-muted-foreground">{usd(row.cv)} · <RoasCell value={row.roas} /></span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Connection({ name, ok, detail }: { name: string; ok: boolean; detail: string }) {
  return (
    <div className="rounded-xl bg-card px-3 py-2 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{name}</p>
      <p className="text-sm">{ok ? "Connected" : "Not connected"} · {detail}</p>
    </div>
  );
}
