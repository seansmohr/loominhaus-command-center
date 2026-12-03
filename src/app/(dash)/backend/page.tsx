import { DemoBanner, PageIntro, StatusBadge } from "@/components/blocks";
import { SimplePost } from "@/components/actions";
import { getBackend } from "@/lib/queries";

export const dynamic = "force-dynamic";

const GROUPS = [
  ["refund", "Refunds"],
  ["address", "Address issues"],
  ["quality_check", "Pending quality checks"],
  ["size_chart", "Pending size charts"],
] as const;

export default async function BackendPage() {
  const data = await getBackend();
  return (
    <div>
      <PageIntro title="Backend" lede="Refunds, address problems, quality holds, and missing size charts. Address checks use Google when GOOGLE_MAPS_API_KEY is set, and a labeled heuristic otherwise." />
      <DemoBanner visibility={data.visibility} />
      <p className="mb-4 text-sm text-muted-foreground">
        Address Validation: {data.maps ? "API key is set" : "not connected — seeded verdicts stay labeled as demo or heuristic"}.
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        {GROUPS.map(([type, label]) => (
          <section key={type} className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <h2 className="mb-2 text-sm font-medium">{label}</h2>
            <div className="space-y-3">
              {data.issues.filter((issue) => issue.type === type).map((issue) => (
                <article key={issue.id} className="border-t border-border/70 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-medium">{issue.title}</h3>
                    <StatusBadge status={issue.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">{issue.detail}</p>
                  {issue.status === "pending" ? (
                    <div className="mt-2 flex gap-2">
                      <SimplePost url={`/api/issues/${issue.id}`} label="Mark resolved" body={{ status: "resolved" }} />
                      {type === "address" ? (
                        <SimplePost url={`/api/addresses/validate`} label="Re-check address" body={{ orderName: issue.orderName }} />
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
              {data.issues.filter((issue) => issue.type === type).length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing in this queue.</p>
              ) : null}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
