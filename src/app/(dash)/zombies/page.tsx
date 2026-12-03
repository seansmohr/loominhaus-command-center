import { DemoBanner, PageIntro } from "@/components/blocks";
import { DecideButtons, SimplePost } from "@/components/actions";
import { getZombies } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function ZombiesPage() {
  const data = await getZombies();
  return (
    <div>
      <PageIntro
        title="Zombies"
        lede={`Active products live at least ${data.settings.minLiveDays} days with spend at or under ${data.settings.maxSpend} and impressions at or under ${data.settings.maxImpressions}. Queuing a removal does not archive it. Approval does.`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="space-y-3">
        {data.rows.map((row) => {
          const proposal = data.proposals.find((item) => item.productId === row.id);
          return (
            <article key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-3 py-3 ring-1 ring-foreground/10">
              <div>
                <h2 className="font-medium">{row.title}</h2>
                <p className="text-xs text-muted-foreground">
                  {row.liveDays == null ? "Unpublished" : `${Math.floor(row.liveDays)} days live`} · 30-day spend {row.d30.spend} · impressions {row.d30.impressions}
                </p>
              </div>
              {proposal?.status === "pending" ? (
                <DecideButtons id={proposal.id} />
              ) : proposal ? (
                <span className="text-sm">{proposal.status}</span>
              ) : (
                <SimplePost url="/api/zombies/propose" label="Queue removal" body={{ productId: row.id }} />
              )}
              {proposal?.error ? <p className="w-full text-xs text-destructive">{proposal.error}</p> : null}
            </article>
          );
        })}
        {data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No zombies under the current rule.</p> : null}
      </div>
    </div>
  );
}
