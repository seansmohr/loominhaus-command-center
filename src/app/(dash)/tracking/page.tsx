import { DemoBanner, PageIntro } from "@/components/blocks";
import { SettingsForm } from "@/components/actions";
import { getTracking, getSettings } from "@/lib/queries";
import { dateTime, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

const BUCKETS = [
  ["stuck", "Stuck"],
  ["pickup", "Orders to pick up"],
  ["exception", "Exceptions"],
  ["expired", "Expired"],
  ["failed_attempt", "Failed delivery attempts"],
  ["missing_tracking", "Fulfilled, no tracking"],
] as const;


function CsRundownPanel({ cs }: { cs: Awaited<ReturnType<typeof getTracking>>["cs"] }) {
  const latest = cs.latest;
  return (
    <section className="mb-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">Customer Service rundown</h2>
        <p className="text-xs text-muted-foreground">
          {latest ? `${cs.openItems} open on ${shortDate(latest.date)}` : "No rundown imported yet."}
        </p>
      </div>
      {latest ? (
        <div className="mt-3 space-y-3">
          <p className="whitespace-pre-wrap text-sm">{latest.summary}</p>
          <ul className="space-y-2 text-sm">
            {latest.items.map((item) => (
              <li key={item.id} className="rounded-lg bg-background/60 px-3 py-2 ring-1 ring-border/60">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium capitalize">{item.type.replace(/_/g, " ")}{item.orderName ? ` · ${item.orderName}` : ""}{item.customer ? ` · ${item.customer}` : ""}</p>
                  <span className={item.open ? "text-amber-800" : "text-muted-foreground"}>{item.status}</span>
                </div>
                {item.note ? <p className="mt-1 text-muted-foreground">{item.note}</p> : null}
                {item.link ? <a className="mt-1 inline-block text-xs underline" href={item.link} target="_blank" rel="noreferrer">Open thread</a> : null}
              </li>
            ))}
            {latest.items.length === 0 ? <li className="text-muted-foreground">No items on this rundown.</li> : null}
          </ul>
          {cs.history.length > 0 ? (
            <div>
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Earlier rundowns</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {cs.history.map((row) => (
                  <li key={row.id}>
                    <p className="font-medium">{shortDate(row.date)} · {row.openItems} open</p>
                    <p className="text-muted-foreground">{row.summary}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default async function TrackingPage() {
  const data = await getTracking();
  const settings = await getSettings();
  return (
    <div>
      <PageIntro title="Tracking & Issues" lede="The supply chain in one view. Stuck, expired, and failed-attempt thresholds are the tracking block in settings." />
      <DemoBanner visibility={data.visibility} />
      <CsRundownPanel cs={data.cs} />
      <section className="mb-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <h2 className="text-sm font-medium">Collection sort log · {data.collectionSorts.length}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Daily 7 AM PT job, plus a run after compare-at changes or newly published products. Each row is the collections touched and whether discounted items were moved to the front.</p>
        <ul className="mt-3 space-y-2 text-sm">
          {data.collectionSorts.map((row) => (
            <li key={row.id} className="rounded-lg bg-background/60 px-3 py-2 ring-1 ring-border/60">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{row.title}</p>
                <span className="text-xs text-muted-foreground">{dateTime(row.occurredAt)} PT</span>
              </div>
              <p className="mt-1 text-muted-foreground">{row.description}</p>
            </li>
          ))}
          {data.collectionSorts.length === 0 ? <li className="text-muted-foreground">No collection sorts recorded yet.</li> : null}
        </ul>
      </section>
      <section className="mb-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <h2 className="text-sm font-medium">Archive log · {data.archives.length}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Products archived from the Ads page (REMOVE or ZOMBIE). Each row is the product, tag, reason and time. Nothing in this list is written twice from the dashboard.</p>
        <ul className="mt-3 space-y-2 text-sm">
          {data.archives.map((row) => (
            <li key={row.id} className="rounded-lg bg-background/60 px-3 py-2 ring-1 ring-border/60">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{row.title}</p>
                <span className="text-xs text-muted-foreground">{dateTime(row.occurredAt)} PT</span>
              </div>
              <p className="mt-1 text-muted-foreground">{row.description}</p>
            </li>
          ))}
          {data.archives.length === 0 ? <li className="text-muted-foreground">No archives recorded yet.</li> : null}
        </ul>
      </section>
      <div className="grid gap-4 xl:grid-cols-[1fr_280px]">
        <div className="grid gap-3 md:grid-cols-2">
          {BUCKETS.map(([key, label]) => {
            const rows = data.orders.filter((order) => order.bucket === key);
            return (
              <section key={key} className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
                <h2 className="text-sm font-medium">{label} · {rows.length}</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {rows.slice(0, 8).map((order) => (
                    <li key={order.id} className="flex justify-between gap-2">
                      <span>{order.name}</span>
                      <span className="text-xs text-muted-foreground">{order.shipmentStatus ?? order.fulfillmentStatus} {order.trackingNumber ?? "no tracking"}</span>
                    </li>
                  ))}
                  {rows.length === 0 ? <li className="text-muted-foreground">None.</li> : null}
                </ul>
              </section>
            );
          })}
        </div>
        <SettingsForm settings={settings} />
      </div>
    </div>
  );
}
