import { DemoBanner, Metric, PageIntro } from "@/components/blocks";
import { getOverview } from "@/lib/queries";
import { usd, roasText } from "@/lib/format";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const data = await getOverview();
  return (
    <div>
      <PageIntro title="Overview" lede="Every store on one page. LoominHaus is the only store wired up, and the list is ready for another." />
      <DemoBanner visibility={data.visibility} />
      {data.cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stores yet. Add one in Admin after the live credentials are connected.</p>
      ) : (
        <div className="grid gap-4">
          {data.cards.map((store) => (
            <Link key={store.id} href="/stores" className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-lg font-medium">{store.name}</h2>
                  <p className="text-xs text-muted-foreground">{store.domain} · {store.myshopifyDomain} · {store.country} {store.currency}</p>
                </div>
                <p className="text-xs text-muted-foreground">{store.products} products · {store.openIssues} open issues</p>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <Metric label="Today" value={store.today ? usd(store.today.revenue) : "—"} hint="Store revenue" />
                <Metric label="7-day spend" value={usd(store.spend7)} />
                <Metric label="7-day ROAS" value={roasText(store.roas7)} hint="Revenue / ad spend" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
