import { DemoBanner, NotConnected, PageIntro } from "@/components/blocks";
import { NoteForm, SimplePost } from "@/components/actions";
import { getResearch } from "@/lib/queries";
import { usd, roasText } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ResearchPage() {
  const data = await getResearch();
  const storeId = data.primaryStoreId;
  return (
    <div className="space-y-6">
      <PageIntro title="Research" lede="A second look next to your own notes: what we already sell, what competitors added, and keyword volume. Keyword Planner runs as one batched call, not one call per word." />
      <DemoBanner visibility={data.visibility} />
      <section>
        <h2 className="text-sm font-medium">What sells here</h2>
        <ul className="mt-2 text-sm">
          {data.sellers.map((row) => (
            <li key={row.title}>{row.title} · {row.type} · {usd(row.conversionValue)} · ROAS {roasText(row.roas)}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-medium">Competitor notes</h2>
        <ul className="mb-3 space-y-2 text-sm">
          {data.notes.map((note) => (
            <li key={note.id} className="rounded-lg bg-card px-3 py-2 ring-1 ring-foreground/10">
              <span className="font-medium">{note.competitor}</span>
              {note.productName ? ` · ${note.productName}` : ""} — {note.observation}
              {data.visibility === "demo" ? <span className="ml-2 text-xs text-muted-foreground">Demo note</span> : null}
            </li>
          ))}
        </ul>
        <NoteForm storeId={storeId} />
      </section>
      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Keyword volume</h2>
          <SimplePost url="/api/research/keywords" label="Pull Keyword Planner" />
        </div>
        {data.visibility !== "demo" && data.google.mode === "unconfigured" && data.keywords.length === 0 ? (
          <NotConnected title="Keyword Planner is not connected" detail="The same Google Ads service account (or OAuth fallback) and customer id are used. Explorer quota still applies, so this button is manual." />
        ) : (
          <ul className="text-sm">
            {data.keywords.map((keyword) => (
              <li key={keyword.keyword} className="flex justify-between gap-3 border-t border-border/50 py-1">
                <span>{keyword.keyword}</span>
                <span className="font-mono text-xs">{keyword.avgMonthlySearches.toLocaleString("en-US")} · {keyword.competition} · {keyword.source}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
