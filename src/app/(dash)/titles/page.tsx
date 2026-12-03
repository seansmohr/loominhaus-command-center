import { DemoBanner, PageIntro } from "@/components/blocks";
import { KeywordUpload, QueueButtons, TagRun, DismissButton } from "@/components/rules";
import { getTitles } from "@/lib/queries";
import { dateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function TitlesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const tag = typeof params.tag === "string" ? params.tag : "";
  const data = await getTitles(tag);
  const s = data.settings;
  return (
    <div>
      <PageIntro
        title="Title Rename"
        lede={`Pick the products by tag (for example TAG3DEC), then Run rename. Each product gets 3 titles ranked by keyword search volume, built in Romas's format (${s.template}, max ${s.maxWords} words) with the highest-volume keyword right after the name. Sources: our store titles, ${s.competitors.length} competitors' best-seller pages, and your Keyword Planner export. Approving a title queues it for Build; nothing is written to Shopify from here.`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-3 space-y-3 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
        <TagRun tags={data.tags} counts={data.tagCounts} current={data.tag} />
        <div>
          <p className="mb-1 text-xs text-muted-foreground">
            Keyword Planner export: {data.upload ? `${data.upload.count} keywords from ${data.upload.filename ?? "upload"} (${dateTime(data.upload.at)} PT)` : "none uploaded yet"}. Upload replaces the previous file.
          </p>
          <KeywordUpload />
        </div>
        <p className="text-xs text-muted-foreground">
          Competitors (edit in Admin): {s.competitors.join(", ")}.
          {data.competitors ? ` Last read ${dateTime(data.competitors.at)} PT: ${data.competitors.stores.map((c) => `${c.domain} ${c.titles.length}${c.error ? ` (${c.error})` : ""}`).join(", ")}.` : ""}
        </p>
        {data.lastRun ? (
          <p className="text-xs text-muted-foreground">
            Last run {dateTime(data.lastRun.at)} PT on {data.lastRun.tag}: {data.lastRun.products} products, {data.lastRun.keywords} keywords with volume. {data.lastRun.volumeNote}
          </p>
        ) : null}
      </div>
      {!data.tag ? <p className="text-sm text-muted-foreground">Pick a tag to see its products.</p> : null}
      <div className="mt-4 space-y-3">
        {data.rows.map((row) => (
          <article key={row.id} className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <h2 className="font-medium">{row.title}</h2>
            <p className="text-xs text-muted-foreground">{row.status} · {row.productType}{row.issues.length ? ` · ${row.issues.join(" · ")}` : ""}</p>
            {row.proposal && row.proposal.status !== "pending" ? (
              <p className="mt-2 text-sm">
                {row.proposal.status === "approved" ? "Approved, queued for Build:" : "Applied:"} <span className="font-medium">{row.proposal.proposedValue}</span>
              </p>
            ) : row.proposal ? (
              <div className="mt-2 space-y-2">
                {row.proposal.options.map((option, index) => (
                  <div key={option.title} className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-background px-3 py-2 ring-1 ring-border">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{index + 1}. {option.title}</p>
                      <p className="text-xs text-muted-foreground">{option.reasoning}</p>
                    </div>
                    <QueueButtons id={row.proposal!.id} option={index} approveLabel="Approve this title" />
                  </div>
                ))}
                <DismissButton id={row.proposal.id} />
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No suggestions yet. Run rename.</p>
            )}
          </article>
        ))}
        {data.tag && data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No products have the tag {data.tag}.</p> : null}
      </div>
    </div>
  );
}
