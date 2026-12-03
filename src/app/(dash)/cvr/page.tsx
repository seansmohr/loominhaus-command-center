import { DemoBanner, PageIntro } from "@/components/blocks";
import { ChangeForm } from "@/components/actions";
import { TrendChart } from "@/components/charts";
import { getCvr } from "@/lib/queries";
import { dateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function CvrPage() {
  const data = await getCvr();
  return (
    <div>
      <PageIntro title="CVR" lede="Every store change is logged with a time and a description, by hand or from a Shopify webhook, and drawn on the conversion-rate and revenue charts." />
      <DemoBanner visibility={data.visibility} />
      {data.stores.map((store) => (
        <section key={store.id} className="space-y-4">
          <h2 className="text-lg font-medium">{store.name}</h2>
          <TrendChart
            data={store.days}
            lines={[
              { key: "revenue", name: "Revenue", color: "#60a5fa" },
              { key: "conversionRate", name: "CVR %", color: "#34d399" },
            ]}
            markers={store.changes.map((change) => ({ date: change.date, title: change.title }))}
          />
          <ul className="space-y-2">
            {store.changes.map((change) => (
              <li key={change.id} className="rounded-lg bg-card px-3 py-2 ring-1 ring-foreground/10">
                <p className="text-sm font-medium">{change.title}</p>
                <p className="text-xs text-muted-foreground">{dateTime(change.occurredAt)} · {change.source}</p>
                <p className="text-sm">{change.description}</p>
              </li>
            ))}
          </ul>
          <ChangeForm storeId={store.id} />
        </section>
      ))}
    </div>
  );
}
