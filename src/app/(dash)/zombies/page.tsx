import { DemoBanner, PageIntro } from "@/components/blocks";
import { QueueButtons, RunButton } from "@/components/rules";
import { getZombies } from "@/lib/queries";
import { dateTime, usd } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ZombiesPage() {
  const data = await getZombies();
  const r = data.rules;
  const open = data.proposals.filter((p) => p.status === "pending");
  return (
    <div>
      <PageIntro
        title="Zombies"
        lede={`Active products advertised at least ${r.zombieDays} days, under ${usd(r.zombieMaxSpend)} lifetime spend, and no sale. You trigger the check. Each zombie gets an archive suggestion; Approve queues it for Build, nothing is archived from here.`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <RunButton url="/api/zombies/run" label="Run zombie check" busyLabel="Checking…" />
        {data.lastRun ? (
          <p className="text-xs text-muted-foreground">
            Last check {dateTime(data.lastRun.at)} PT: {data.lastRun.checked} active products checked, {data.lastRun.found.length} zombies. Longest advertised so far: {data.lastRun.maxAdvertisedDays} days.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Not run yet.</p>
        )}
      </div>
      <div className="space-y-3">
        {open.map((p) => (
          <article key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-3 py-3 ring-1 ring-foreground/10">
            <div>
              <h2 className="font-medium">{p.productTitle}</h2>
              <p className="text-xs text-muted-foreground">{p.reasoning}</p>
            </div>
            <QueueButtons id={p.id} approveLabel="Approve archive" />
          </article>
        ))}
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {data.lastRun ? "No zombies waiting for a decision." : "Run the check to look for zombies."}
          </p>
        ) : null}
        {data.proposals.filter((p) => p.status !== "pending").length ? (
          <div>
            <h3 className="mt-4 text-sm font-medium">Decided</h3>
            <ul className="text-sm">
              {data.proposals.filter((p) => p.status !== "pending").map((p) => (
                <li key={p.id}>{p.productTitle} · {p.status === "approved" ? "queued for Build" : p.status}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
