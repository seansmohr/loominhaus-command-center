import { DemoBanner, PageIntro } from "@/components/blocks";
import { DecideButtons, SimplePost } from "@/components/actions";
import { getTitles } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function TitlesPage() {
  const data = await getTitles();
  return (
    <div>
      <PageIntro
        title="Title Rename"
        lede="Suggestions use keyword volume and stay inside Merchant Center rules: 150 characters, no promotional text, no shouted words, and no word repeated three times. Approval writes the title to Shopify and logs it on CVR. Rejection writes nothing."
      />
      <DemoBanner visibility={data.visibility} />
      <p className="mb-3 text-sm text-muted-foreground">
        Merchant Center {data.merchantId ? `account ${data.merchantId}` : "is optional and not connected"}. Title rules are checked locally either way.
      </p>
      <SimplePost url="/api/titles/generate" label="Regenerate suggestions" />
      <div className="mt-4 space-y-3">
        {data.rows.map((row) => (
          <article key={row.id} className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <h2 className="font-medium">{row.title}</h2>
            <p className="text-xs text-muted-foreground">{row.issues.length ? row.issues.join(" · ") : "No rule breaks on the current title."}</p>
            {row.proposal ? (
              <div className="mt-2">
                <p className="text-sm">Suggested: {row.proposal.proposedValue}</p>
                <p className="text-sm text-muted-foreground">{row.proposal.reasoning}</p>
                <p className="mt-1 text-xs uppercase text-muted-foreground">{row.proposal.status}</p>
                {row.proposal.status === "pending" ? <div className="mt-2"><DecideButtons id={row.proposal.id} /></div> : null}
                {row.proposal.error ? <p className="text-xs text-destructive">{row.proposal.error}</p> : null}
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No rewrite is waiting. Regenerate if the keyword list changed.</p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
