import { DemoBanner, PageIntro } from "@/components/blocks";
import { QueueButtons, RunButton } from "@/components/rules";
import { getProductCheck } from "@/lib/queries";
import { dateTime, usd } from "@/lib/format";

export const dynamic = "force-dynamic";

function n2(value: number | null | undefined) {
  return value == null ? "—" : value.toFixed(2);
}

export default async function ProductCheckPage() {
  const data = await getProductCheck();
  const r = data.rules;
  const over = data.share.pct != null && data.share.pct > r.capMaxPct;
  return (
    <div>
      <PageIntro
        title="Product Check"
        lede={`Jarne's daily rules (Dec 3) on lifetime ad data since launch. Suggestions only: Approve queues the change for Build, who checks live price and compare-at changes with Adsy first. Nothing is written to Shopify from here.`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <RunButton url="/api/product-rules/run" label="Run rules now" />
        <p className="text-xs text-muted-foreground">
          {data.lastRun ? `Last run ${dateTime(data.lastRun.at)} PT (${data.lastRun.trigger}). ` : "Not run yet. "}
          Runs with every sync (cron) and on demand.{data.adsStart ? ` Ads data since ${data.adsStart}.` : ""}
        </p>
      </div>

      <section className={`mb-4 rounded-xl px-4 py-3 ring-1 ${over ? "bg-red-50 ring-red-300" : "bg-card ring-foreground/10"}`}>
        <h2 className="text-sm font-medium">Compare-at guard</h2>
        <p className="text-sm">
          {data.share.pct == null ? "No active products." : `${data.share.withCompareAt} of ${data.share.active} active products (${data.share.pct.toFixed(0)}%) have a compare-at price. Target ${r.capMinPct}-${r.capMaxPct}%.`}
          {over ? " Over the cap: Google may treat the store as a discount store. Remove compare-at from products the rules do not qualify." : ""}
        </p>
      </section>

      <details className="mb-4 text-xs text-muted-foreground">
        <summary className="cursor-pointer">Rules</summary>
        <ul className="mt-1 list-disc pl-5">
          <li>{r.compareAt30Sales} sale or {r.compareAt30Clicks} clicks: 30% compare-at (price / 0.7, rounded up to .99).</li>
          <li>{r.compareAt50Sales} sales: 50% compare-at (price / 0.5).</li>
          <li>IMPROVE: no sale and spend at least {r.improveSpendPct}% of the selling price. Better image, lower price or a discount. Never the title.</li>
          <li>REMOVE: no sale and spend at least {r.removeSpendPct}% of the selling price. Archive.</li>
          <li>After a sale, ROAS under {r.archiveRoasBelow}: archive.</li>
          <li>Profitable products (ROAS above break-even, revenue / (revenue - COGS)) are never flagged.</li>
          <li>Selling price is the lowest-priced variant. Only ACTIVE products are checked.</li>
        </ul>
      </details>

      <h2 className="mb-2 text-sm font-medium">Today&apos;s suggestions · {data.pending.length}</h2>
      <div className="mb-6 space-y-2">
        {data.pending.map((p) => (
          <article key={p.id} className="rounded-xl bg-card px-3 py-3 ring-1 ring-foreground/10">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{p.label}</p>
                <h3 className="font-medium">{p.productTitle}</h3>
                <p className="text-sm">{p.currentValue} → <span className="font-medium">{p.proposedValue}</span></p>
                <p className="text-xs text-muted-foreground">{p.reasoning}</p>
              </div>
              <QueueButtons id={p.id} />
            </div>
          </article>
        ))}
        {data.pending.length === 0 ? <p className="text-sm text-muted-foreground">No rule fires today.</p> : null}
      </div>

      <h2 className="mb-2 text-sm font-medium">Approved actions for Build · {data.approved.length}</h2>
      <div className="mb-6 overflow-auto rounded-xl ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>{["Approved", "Action", "Product", "Change", "Status"].map((h) => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr>
          </thead>
          <tbody>
            {data.approved.map((p) => (
              <tr key={p.id} className="border-t border-border/60">
                <td className="px-2 py-1 text-xs">{p.decidedAt ? dateTime(p.decidedAt) : "—"}</td>
                <td className="px-2 py-1 text-xs">{p.label}</td>
                <td className="px-2 py-1">{p.productTitle}</td>
                <td className="px-2 py-1 text-xs">{p.proposedValue}</td>
                <td className="px-2 py-1 text-xs">{p.status === "failed" ? `Failed: ${p.error ?? ""}` : "Queued for Build (Adsy check first)"}</td>
              </tr>
            ))}
            {data.approved.length === 0 ? <tr><td colSpan={5} className="px-2 py-2 text-muted-foreground">Nothing approved and waiting.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {data.applied.length ? (
        <>
          <h2 className="mb-2 text-sm font-medium">Applied by Build</h2>
          <ul className="mb-6 text-sm">
            {data.applied.map((p) => <li key={p.id}>{p.appliedAt ? dateTime(p.appliedAt) : ""} · {p.productTitle} · {p.proposedValue}{p.appliedNote ? ` · ${p.appliedNote}` : ""}</li>)}
          </ul>
        </>
      ) : null}

      <h2 className="mb-2 text-sm font-medium">All active products (lifetime)</h2>
      <div className="overflow-auto rounded-xl ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>{["Product", "Price", "Spend", "Spend %", "Clicks", "Sales", "Net", "ROAS", "Break-even", "Compare-at", "Rule"].map((h) => <th key={h} className="px-2 py-2 text-right first:text-left">{h}</th>)}</tr>
          </thead>
          <tbody>
            {data.evaluations
              .slice()
              .sort((a, b) => b.spend - a.spend)
              .map((e) => (
                <tr key={e.id} className={`border-t border-border/60 ${e.profitable ? "bg-emerald-50" : e.rule ? "bg-amber-50" : ""}`} title={e.reasoning}>
                  <td className="px-2 py-1">{e.title}</td>
                  <td className="px-2 py-1 text-right font-mono">{usd(e.sellingPrice)}</td>
                  <td className="px-2 py-1 text-right font-mono">{usd(e.spend)}</td>
                  <td className="px-2 py-1 text-right font-mono">{e.spendPct == null ? "—" : `${e.spendPct.toFixed(1)}%`}</td>
                  <td className="px-2 py-1 text-right font-mono">{e.clicks}</td>
                  <td className="px-2 py-1 text-right font-mono">{e.sales}</td>
                  <td className="px-2 py-1 text-right font-mono">{usd(e.netRevenue)}</td>
                  <td className="px-2 py-1 text-right font-mono">{n2(e.roas)}</td>
                  <td className="px-2 py-1 text-right font-mono">{n2(e.breakEvenRoas)}</td>
                  <td className="px-2 py-1 text-right font-mono">{e.discountPct == null ? "—" : `${e.discountPct.toFixed(0)}%`}</td>
                  <td className="px-2 py-1 text-right text-xs">{e.profitable ? "Profitable, leave" : e.rule ?? "—"}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
