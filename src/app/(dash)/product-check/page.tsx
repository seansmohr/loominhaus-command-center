import { DemoBanner, PageIntro, RoasCell } from "@/components/blocks";
import { SettingsForm } from "@/components/actions";
import { getProductCheck, getSettings } from "@/lib/queries";
import { usd } from "@/lib/format";

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = {
  spend_without_sales: "Spend without sales",
  dropping_roas: "Dropping ROAS",
  high_cpc: "CPC too high",
  improve: "Products to improve",
};

export default async function ProductCheckPage() {
  const data = await getProductCheck();
  const settings = await getSettings();
  return (
    <div>
      <PageIntro title="Product Check" lede="Flags use the thresholds below: spend with no conversion value, a 7-day ROAS that has fallen versus 30 days, CPC over the cap, and ROAS that is alive but too low. Winners sit underneath." />
      <DemoBanner visibility={data.visibility} />
      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          {Object.entries(LABELS).map(([flag, label]) => {
            const rows = data.rows.filter((row) => row.flags.includes(flag as never));
            return (
              <section key={flag}>
                <h2 className="text-sm font-medium">{label} · {rows.length}</h2>
                <ul className="mt-1 space-y-1 text-sm">
                  {rows.map((row) => (
                    <li key={row.id} className="flex justify-between gap-3">
                      <span>{row.title}</span>
                      <span className="font-mono text-xs">{usd(row.d30.spend)} · <RoasCell value={row.d30.roas} /></span>
                    </li>
                  ))}
                  {rows.length === 0 ? <li className="text-muted-foreground">None.</li> : null}
                </ul>
              </section>
            );
          })}
          <section>
            <h2 className="text-sm font-medium">Winning categories</h2>
            <ul className="text-sm">
              {data.categories.map((row) => (
                <li key={row.category}>{row.category} · ROAS {row.roas?.toFixed(2)} · spend {usd(row.spend)}</li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="text-sm font-medium">Best products</h2>
            <ul className="text-sm">{data.best.map((row) => <li key={row.id}>{row.title} · {row.d30.roas?.toFixed(2)}</li>)}</ul>
          </section>
          <section>
            <h2 className="text-sm font-medium">Top sellers</h2>
            <ul className="text-sm">{data.sellers.map((row) => <li key={row.id}>{row.title} · {usd(row.d30.conversionValue)}</li>)}</ul>
          </section>
        </div>
        <SettingsForm settings={settings} />
      </div>
    </div>
  );
}
