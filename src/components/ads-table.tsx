"use client";

import { Fragment, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RoasCell, Direction } from "@/components/blocks";
import { toCsv } from "@/lib/csv";
import { pct, usd } from "@/lib/format";

type Window = { spend: number; conversionValue: number; impressions: number; roas: number | null };
export type AdRow = {
  id: string;
  title: string;
  status: string;
  productType: string;
  tags: string[];
  adDays: number;
  variantCount: number;
  variants: { sku: string; title: string; price: number; landedCost: number | null }[];
  cost: number | null;
  refunds: number;
  clicks: number;
  ctr: number | null;
  cpc: number | null;
  d7: Window;
  d14: Window;
  d30: Window;
  direction: "up" | "down" | "flat" | "unknown";
};

type SortKey = "title" | "roas7" | "roas14" | "roas30" | "spend" | "cpc" | "ctr" | "adDays";

export function AdsTable({ rows, tags }: { rows: AdRow[]; tags: string[] }) {
  const [search, setSearch] = useState("");
  const [minRoas, setMinRoas] = useState("");
  const [maxRoas, setMaxRoas] = useState("");
  const [minDays, setMinDays] = useState("");
  const [minCost, setMinCost] = useState("");
  const [status, setStatus] = useState("ALL");
  const [tag, setTag] = useState("ALL");
  const [sort, setSort] = useState<SortKey>("roas7");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [open, setOpen] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = rows.filter((row) => {
      const hay = `${row.title} ${row.variants.map((variant) => variant.sku).join(" ")} ${row.tags.join(" ")}`.toLowerCase();
      if (query && !hay.includes(query)) return false;
      const roas = row.d7.roas;
      if (minRoas && (roas == null || roas < Number(minRoas))) return false;
      if (maxRoas && (roas == null || roas > Number(maxRoas))) return false;
      if (minDays && row.adDays < Number(minDays)) return false;
      if (minCost && row.d30.spend < Number(minCost)) return false;
      if (status !== "ALL" && row.status !== status) return false;
      if (tag !== "ALL" && !row.tags.includes(tag)) return false;
      return true;
    });
    const value = (row: AdRow) => {
      if (sort === "title") return row.title;
      if (sort === "roas7") return row.d7.roas ?? -1;
      if (sort === "roas14") return row.d14.roas ?? -1;
      if (sort === "roas30") return row.d30.roas ?? -1;
      if (sort === "spend") return row.d30.spend;
      if (sort === "cpc") return row.cpc ?? -1;
      if (sort === "ctr") return row.ctr ?? -1;
      return row.adDays;
    };
    return list.sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const cmp = typeof left === "string" ? left.localeCompare(String(right)) : Number(left) - Number(right);
      return dir === "asc" ? cmp : -cmp;
    });
  }, [rows, search, minRoas, maxRoas, minDays, minCost, status, tag, sort, dir]);

  function toggle(key: SortKey) {
    if (sort === key) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setSort(key);
      setDir(key === "title" ? "asc" : "desc");
    }
  }

  function exportCsv() {
    const csv = toCsv(
      filtered.map((row) => ({
        product: row.title,
        status: row.status,
        variants: row.variantCount,
        cost: row.cost ?? "",
        conversion_value_30d: row.d30.conversionValue,
        refunds: row.refunds,
        clicks: row.clicks,
        ctr: row.ctr ?? "",
        cpc: row.cpc ?? "",
        roas_7d: row.d7.roas ?? "",
        spend_7d: row.d7.spend,
        cv_7d: row.d7.conversionValue,
        impr_7d: row.d7.impressions,
        roas_14d: row.d14.roas ?? "",
        spend_14d: row.d14.spend,
        cv_14d: row.d14.conversionValue,
        impr_14d: row.d14.impressions,
        roas_30d: row.d30.roas ?? "",
        spend_30d: row.d30.spend,
        cv_30d: row.d30.conversionValue,
        impr_30d: row.d30.impressions,
        direction: row.direction,
        tags: row.tags.join("|"),
      })),
    );
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "loominhaus-ads.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const th = "sticky top-0 bg-card px-2 py-2 text-right font-medium whitespace-nowrap";

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input className="w-52" placeholder="Search title, SKU, tag" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Input className="w-32" placeholder="Min ROAS 7D" value={minRoas} onChange={(event) => setMinRoas(event.target.value)} inputMode="decimal" />
        <Input className="w-32" placeholder="Max ROAS 7D" value={maxRoas} onChange={(event) => setMaxRoas(event.target.value)} inputMode="decimal" />
        <Input className="w-32" placeholder="Min ad days" value={minDays} onChange={(event) => setMinDays(event.target.value)} inputMode="numeric" />
        <Input className="w-36" placeholder="Min 30D spend" value={minCost} onChange={(event) => setMinCost(event.target.value)} inputMode="decimal" />
        <select className="h-8 w-36 rounded-lg border border-input bg-transparent px-2 text-sm" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="ALL">Any status</option>
          <option>ACTIVE</option>
          <option>DRAFT</option>
          <option>ARCHIVED</option>
        </select>
        <select className="h-8 w-36 rounded-lg border border-input bg-transparent px-2 text-sm" value={tag} onChange={(event) => setTag(event.target.value)}>
          <option value="ALL">Any tag</option>
          {tags.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <Button variant="outline" onClick={exportCsv}>
          Export CSV
        </Button>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">{filtered.length} products. ROAS is conversion value divided by spend. Direction compares 7-day ROAS with 30-day ROAS.</p>
      <div className="max-h-[70vh] overflow-auto rounded-xl ring-1 ring-foreground/10">
        <table className="w-max min-w-full border-collapse text-xs">
          <thead>
            <tr className="text-muted-foreground">
              <th className="sticky top-0 left-0 z-20 bg-card px-2 py-2 text-left">Product</th>
              <Sortable label="Status" />
              <th className={th}>Variants</th>
              <th className={th}>Cost</th>
              <th className={th}>CV 30D</th>
              <th className={th}>Refunds</th>
              <th className={th}>Clicks</th>
              <th className={`${th} cursor-pointer`} onClick={() => toggle("ctr")}>CTR</th>
              <th className={`${th} cursor-pointer`} onClick={() => toggle("cpc")}>CPC</th>
              <th className={`${th} cursor-pointer`} onClick={() => toggle("roas7")}>7D ROAS</th>
              <th className={th}>7D Spend</th>
              <th className={th}>7D CV</th>
              <th className={th}>7D Impr</th>
              <th className={`${th} cursor-pointer`} onClick={() => toggle("roas14")}>14D ROAS</th>
              <th className={th}>14D Spend</th>
              <th className={th}>14D CV</th>
              <th className={th}>14D Impr</th>
              <th className={`${th} cursor-pointer`} onClick={() => toggle("roas30")}>30D ROAS</th>
              <th className={`${th} cursor-pointer`} onClick={() => toggle("spend")}>30D Spend</th>
              <th className={th}>30D CV</th>
              <th className={th}>30D Impr</th>
              <th className={th}>Trend</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <Fragment key={row.id}>
                <tr className="border-t border-border/70 odd:bg-background/40">
                  <td className="sticky left-0 z-10 bg-card px-2 py-1.5">
                    <button type="button" className="text-left" onClick={() => setOpen(open === row.id ? null : row.id)}>
                      <span className="mr-2 inline-flex size-7 items-center justify-center rounded bg-primary/20 text-[10px] text-primary-foreground">
                        {row.productType.slice(0, 2)}
                      </span>
                      <span className="font-medium">{row.title}</span>
                    </button>
                  </td>
                  <td className="px-2">{row.status}</td>
                  <td className="px-2 text-right font-mono">{row.variantCount}</td>
                  <td className="px-2 text-right font-mono">{row.cost == null ? "—" : usd(row.cost)}</td>
                  <td className="px-2 text-right font-mono">{usd(row.d30.conversionValue)}</td>
                  <td className="px-2 text-right font-mono">{usd(row.refunds)}</td>
                  <td className="px-2 text-right font-mono">{row.clicks}</td>
                  <td className="px-2 text-right font-mono">{row.ctr == null ? "—" : pct(row.ctr * 100)}</td>
                  <td className="px-2 text-right font-mono">{row.cpc == null ? "—" : usd(row.cpc)}</td>
                  <WindowCells window={row.d7} />
                  <WindowCells window={row.d14} />
                  <WindowCells window={row.d30} />
                  <td className="px-2 text-right"><Direction value={row.direction} /></td>
                </tr>
                {open === row.id ? (
                  <tr className="bg-muted/40">
                    <td colSpan={23} className="px-3 py-2">
                      {row.variants.map((variant) => (
                        <span key={variant.sku} className="mr-4 font-mono text-[11px]">
                          {variant.sku} · {variant.title} · {usd(variant.price)} · cost {variant.landedCost == null ? "—" : usd(variant.landedCost)}
                        </span>
                      ))}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Sortable({ label }: { label: string }) {
  return <th className="sticky top-0 bg-card px-2 py-2 text-left font-medium">{label}</th>;
}

function WindowCells({ window }: { window: Window }) {
  return (
    <>
      <td className="p-0 text-right align-middle"><RoasCell value={window.roas} /></td>
      <td className="px-2 text-right font-mono">{usd(window.spend)}</td>
      <td className="px-2 text-right font-mono">{usd(window.conversionValue)}</td>
      <td className="px-2 text-right font-mono">{window.impressions.toLocaleString("en-US")}</td>
    </>
  );
}
