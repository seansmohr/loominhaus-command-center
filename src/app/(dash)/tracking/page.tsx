import { DemoBanner, PageIntro } from "@/components/blocks";
import { SettingsForm } from "@/components/actions";
import { getTracking, getSettings } from "@/lib/queries";

export const dynamic = "force-dynamic";

const BUCKETS = [
  ["stuck", "Stuck"],
  ["pickup", "Orders to pick up"],
  ["exception", "Exceptions"],
  ["expired", "Expired"],
  ["failed_attempt", "Failed delivery attempts"],
  ["missing_tracking", "Fulfilled, no tracking"],
] as const;

export default async function TrackingPage() {
  const data = await getTracking();
  const settings = await getSettings();
  return (
    <div>
      <PageIntro title="Tracking & Issues" lede="The supply chain in one view. Stuck, expired, and failed-attempt thresholds are the tracking block in settings." />
      <DemoBanner visibility={data.visibility} />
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
