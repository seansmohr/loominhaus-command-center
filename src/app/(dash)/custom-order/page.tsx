import { DemoBanner, PageIntro } from "@/components/blocks";
import { getCustomOrders } from "@/lib/queries";
import { usd } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function CustomOrderPage() {
  const data = await getCustomOrders();
  const flagged = data.orders.filter((order) => order.cannotFulfill);
  return (
    <div>
      <PageIntro title="Custom Order" lede="When Fulfilz cannot ship a piece, export the order for another supplier. CSV and JSON use the same fields." />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-3 flex gap-2">
        <a className="rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground" href="/api/custom-orders/export?format=csv">
          Export flagged CSV
        </a>
        <a className="rounded-lg border border-border px-3 py-1.5 text-sm" href="/api/custom-orders/export?format=json">
          Export flagged JSON
        </a>
      </div>
      <div className="space-y-3">
        {(flagged.length ? flagged : data.orders).map((order) => (
          <article key={order.id} className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{order.name} · {usd(order.total)}</h2>
              <span className="text-xs text-muted-foreground">{order.cannotFulfill ? "Supplier cannot fulfil" : "Unfulfilled"}</span>
            </div>
            <p className="text-sm text-muted-foreground">{order.shipTo}</p>
            {order.note ? <p className="text-sm">{order.note}</p> : null}
            <ul className="mt-1 text-sm">
              {order.lines.map((line) => (
                <li key={line.sku}>{line.quantity} × {line.sku} · {line.title}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}
