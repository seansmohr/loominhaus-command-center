import { DemoBanner, PageIntro } from "@/components/blocks";
import { TrendChart } from "@/components/charts";
import { getProfit } from "@/lib/queries";
import { usd, pct } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ProfitPage() {
  const data = await getProfit();
  return (
    <div>
      <PageIntro
        title="Profit"
        lede={`Revenue minus COGS, ad spend, payment fees (${pct(data.fees.rate * 100)} plus ${usd(data.fees.fixed)} per order), and refunds. Revenue here is gross of refunds so refunds are not subtracted twice.`}
      />
      <DemoBanner visibility={data.visibility} />
      {data.stores.map((store) => {
        const totals = store.days.reduce(
          (sum, day) => ({
            revenue: sum.revenue + day.revenue,
            cogs: sum.cogs + day.cogs,
            adSpend: sum.adSpend + day.adSpend,
            fees: sum.fees + day.fees,
            refunds: sum.refunds + day.refunds,
            profit: sum.profit + day.profit,
          }),
          { revenue: 0, cogs: 0, adSpend: 0, fees: 0, refunds: 0, profit: 0 },
        );
        const netRevenue = totals.revenue - totals.refunds;
        const ber = totals.cogs > 0 && netRevenue - totals.cogs > 0 ? netRevenue / (netRevenue - totals.cogs) : null;
        return (
          <section key={store.id} className="space-y-4">
            <h2 className="text-lg font-medium">{store.name}</h2>
            <p className="text-sm text-muted-foreground">
              Break-even ROAS {ber == null ? "—" : ber.toFixed(2)} (net revenue / (net revenue - COGS)) · Blended ROAS{" "}
              {totals.adSpend > 0 ? (netRevenue / totals.adSpend).toFixed(2) : "—"} · Profit %{" "}
              {netRevenue > 0 ? `${((totals.profit / netRevenue) * 100).toFixed(1)}%` : "—"} · Add-to-cart rate{" "}
              {data.analytics?.status === "ok"
                ? `${(data.analytics.atcRate * 100).toFixed(2)}% (Shopify Analytics, ${data.analytics.window})`
                : data.analytics?.status === "unavailable"
                  ? `— (not available from the Shopify API: ${data.analytics.message})`
                  : "— (not synced yet)"}
            </p>
            <TrendChart data={store.days} lines={[{ key: "profit", name: "Profit", color: "#34d399" }, { key: "revenue", name: "Revenue", color: "#60a5fa" }]} />
            <div className="overflow-auto rounded-xl ring-1 ring-foreground/10">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    {["Date", "Revenue", "COGS", "Ad spend", "Fees", "Refunds", "Profit"].map((label) => (
                      <th key={label} className="px-2 py-2 text-right first:text-left">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {store.days.slice().reverse().map((day) => (
                    <tr key={day.date} className="border-t border-border/60">
                      <td className="px-2 py-1">{day.date}</td>
                      <td className="px-2 py-1 text-right font-mono">{usd(day.revenue)}</td>
                      <td className="px-2 py-1 text-right font-mono">{usd(day.cogs)}</td>
                      <td className="px-2 py-1 text-right font-mono">{usd(day.adSpend)}</td>
                      <td className="px-2 py-1 text-right font-mono">{usd(day.fees)}</td>
                      <td className="px-2 py-1 text-right font-mono">{usd(day.refunds)}</td>
                      <td className="px-2 py-1 text-right font-mono">{usd(day.profit)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-border font-medium">
                    <td className="px-2 py-2">Total</td>
                    <td className="px-2 text-right font-mono">{usd(totals.revenue)}</td>
                    <td className="px-2 text-right font-mono">{usd(totals.cogs)}</td>
                    <td className="px-2 text-right font-mono">{usd(totals.adSpend)}</td>
                    <td className="px-2 text-right font-mono">{usd(totals.fees)}</td>
                    <td className="px-2 text-right font-mono">{usd(totals.refunds)}</td>
                    <td className="px-2 text-right font-mono">{usd(totals.profit)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 className="text-sm font-medium">By product, using order lines and 30-day ad spend</h3>
            <div className="overflow-auto rounded-xl ring-1 ring-foreground/10">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    {["SKU", "Product", "Revenue", "COGS", "Ad spend", "Fees", "Refunds", "Profit", "Profit %", "ROAS", "Break-even ROAS"].map((label) => (
                      <th key={label} className="px-2 py-2 text-right first:text-left">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {store.products.map((row) => (
                    <tr key={row.sku} className="border-t border-border/60">
                      <td className="px-2 py-1 font-mono text-xs">{row.sku}</td>
                      <td className="px-2 py-1">{row.title}</td>
                      <td className="px-2 text-right font-mono">{usd(row.revenue)}</td>
                      <td className="px-2 text-right font-mono">{usd(row.cogs)}</td>
                      <td className="px-2 text-right font-mono">{usd(row.adSpend)}</td>
                      <td className="px-2 text-right font-mono">{usd(row.fees)}</td>
                      <td className="px-2 text-right font-mono">{usd(row.refunds)}</td>
                      <td className="px-2 text-right font-mono">{usd(row.profit)}</td>
                      <td className="px-2 text-right font-mono">{row.profitPct == null ? "—" : `${row.profitPct.toFixed(1)}%`}</td>
                      <td className="px-2 text-right font-mono">{row.roas == null ? "—" : row.roas.toFixed(2)}</td>
                      <td className="px-2 text-right font-mono">{row.breakEvenRoas == null ? "—" : row.breakEvenRoas.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
