import { DemoBanner, PageIntro } from "@/components/blocks";
import { CostForm, CsvImport, DecideButtons } from "@/components/actions";
import { getCogs } from "@/lib/queries";
import { dateTime, pct, usd } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function CogsPage() {
  const data = await getCogs();
  return (
    <div>
      <PageIntro
        title="COGS"
        lede={`Landed cost by Fulfilz order and by variant. Order COGS is the sum of every Fulfilz split for that Shopify order, divided by what the customer paid. Variant landed cost is the quantity-weighted average of those per-unit costs. Anything over ${data.maxPercent}% gets a suggested price. Approving a suggested price queues it for Build (Adsy checks it first); nothing is written to Shopify from here. ${data.fulfilzStatus ? `Fulfilz balance ${usd(data.fulfilzStatus.balance)} · last Fulfilz sync ${dateTime(data.fulfilzStatus.capturedAt)} PT.` : data.fulfilz ? "Fulfilz API is configured." : "No Fulfilz import yet — use manual entry or CSV as a backup."}`}
      />
      <DemoBanner visibility={data.visibility} />
      <div className="mb-4 max-w-xl">
        <p className="mb-2 text-xs text-muted-foreground">Manual entry and CSV import still work as a backup if Fulfilz has not sent a cost yet.</p>
        <CsvImport />
      </div>
      {data.orderCogs.length > 0 ? (
        <div className="mb-8 overflow-auto rounded-xl ring-1 ring-foreground/10">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                {["Shopify order", "Products", "Qty", "Paid", "Landed", "Unit", "COGS", "Suggested"].map((label) => (
                  <th key={label} className="px-2 py-2 text-left">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.orderCogs.map((row) => (
                <tr key={row.orderName} className={`border-t border-border/60 ${row.flagged ? "bg-red-500/10" : ""}`}>
                  <td className="px-2 py-1 font-mono">{row.orderName}</td>
                  <td className="px-2 py-1">{row.titles || "—"}</td>
                  <td className="px-2 py-1 font-mono">{row.quantity || "—"}</td>
                  <td className="px-2 py-1 font-mono">{usd(row.paid)}</td>
                  <td className="px-2 py-1 font-mono">{usd(row.landed)}</td>
                  <td className="px-2 py-1 font-mono">{row.unitLanded == null ? "—" : usd(row.unitLanded)}</td>
                  <td className="px-2 py-1 font-mono">{pct(row.cogsPercent)}</td>
                  <td className="px-2 py-1 font-mono">{row.suggestedPrice == null ? "—" : usd(row.suggestedPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="overflow-auto rounded-xl ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              {["Product", "SKU", "Price", "Landed", "COGS", "Source", "Suggested", "Approval", "Manual"].map((label) => (
                <th key={label} className="px-2 py-2 text-left">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.variants.map((variant) => {
              const proposal = data.proposals.find((item) => item.variantId === variant.id);
              return (
                <tr key={variant.id} className={`border-t border-border/60 ${variant.flagged ? "bg-red-500/10" : ""}`}>
                  <td className="px-2 py-1">{variant.productTitle} / {variant.title}</td>
                  <td className="px-2 py-1 font-mono text-xs">{variant.sku}</td>
                  <td className="px-2 py-1 font-mono">{usd(variant.price)}</td>
                  <td className="px-2 py-1 font-mono">{variant.landedCost == null ? "—" : usd(variant.landedCost)}</td>
                  <td className="px-2 py-1 font-mono">{pct(variant.cogsPercent)}</td>
                  <td className="px-2 py-1">{variant.costSource ?? "—"}</td>
                  <td className="px-2 py-1 font-mono">{variant.suggestedPrice == null || !variant.flagged ? "—" : usd(variant.suggestedPrice)}</td>
                  <td className="px-2 py-1">
                    {proposal?.status === "pending" ? <DecideButtons id={proposal.id} /> : proposal ? proposal.status : "—"}
                    {proposal?.error ? <p className="text-xs text-destructive">{proposal.error}</p> : null}
                  </td>
                  <td className="px-2 py-1"><CostForm variantId={variant.id} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
