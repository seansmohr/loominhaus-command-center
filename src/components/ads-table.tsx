"use client";

import { Fragment, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RoasCell, Direction } from "@/components/blocks";
import { toCsv } from "@/lib/csv";
import { usd, usdShort, pct, eventsText } from "@/lib/format";
import { ArchiveButton } from "@/components/archive-button";
import { canArchiveTag } from "@/lib/archive-copy";

type Window = {
  spend: number;
  conversionValue: number;
  netRevenue: number;
  impressions: number;
  clicks?: number;
  roas: number | null;
  platformRoas: number | null;
  cpc: number | null;
  spendPct?: number | null;
  atc?: number | null;
  checkouts?: number | null;
  atcRate?: number | null;
  checkoutRate?: number | null;
};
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
  sellingPrice?: number | null;
  priceMax?: number | null;
  refunds: number;
  clicks: number;
  ctr: number | null;
  cpc: number | null;
  d7: Window;
  d14: Window;
  d30: Window;
  direction: "up" | "down" | "flat" | "unknown";
  adTag?: "REMOVE" | "IMPROVE" | "ZOMBIE" | null;
  adTagReason?: string | null;
  adTagAction?: string | null;
  lifeSpend?: number;
  lifeSales?: number;
};

type TagFilter = "ALL" | "REMOVE" | "IMPROVE" | "ZOMBIE" | "NONE";
const TAG_STYLE: Record<string, string> = {
  REMOVE: "bg-red-100 text-red-800",
  IMPROVE: "bg-amber-100 text-amber-800",
  ZOMBIE: "bg-zinc-200 text-zinc-800",
};

type WindowKey = "d30" | "d14" | "d7";
type MetricKey = "spend" | "spct" | "cv" | "cpc" | "roas" | "atc" | "atcr" | "chk";
type SortKey = "title" | "trend" | "price" | `${WindowKey}${Capitalize<MetricKey>}`;

const WINDOWS: { key: WindowKey; label: string }[] = [
  { key: "d30", label: "30D" },
  { key: "d14", label: "14D" },
  { key: "d7", label: "7D" },
];

const METRICS: { key: MetricKey; label: string }[] = [
  { key: "spend", label: "Spend" },
  { key: "spct", label: "Spend %" },
  { key: "cv", label: "Net" },
  { key: "cpc", label: "CPC" },
  { key: "roas", label: "ROAS" },
  { key: "atc", label: "ATC" },
  { key: "atcr", label: "ATC %" },
  { key: "chk", label: "Chk %" },
];

function sortKeyFor(window: WindowKey, metric: MetricKey): SortKey {
  return `${window}${metric[0].toUpperCase()}${metric.slice(1)}` as SortKey;
}

export function AdsTable({ rows, tags, previewArchive, funnelProductLevel }: { rows: AdRow[]; tags: string[]; previewArchive?: boolean; funnelProductLevel?: boolean | null }) {
  const [search, setSearch] = useState("");
  const [minRoas, setMinRoas] = useState("");
  const [maxRoas, setMaxRoas] = useState("");
  const [minDays, setMinDays] = useState("");
  const [minCost, setMinCost] = useState("");
  const [status, setStatus] = useState("ALL");
  const [tag, setTag] = useState("ALL");
  const [adTag, setAdTag] = useState<TagFilter>("ALL");
  const [sort, setSort] = useState<SortKey>("d30Spend");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [open, setOpen] = useState<string | null>(null);
  const source = previewArchive ? [previewArchiveRow(), ...rows] : rows;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = source.filter((row) => {
      const hay = `${row.title} ${row.variants.map((variant) => variant.sku).join(" ")} ${row.tags.join(" ")}`.toLowerCase();
      if (query && !hay.includes(query)) return false;
      const roas = row.d7.roas;
      if (minRoas && (roas == null || roas < Number(minRoas))) return false;
      if (maxRoas && (roas == null || roas > Number(maxRoas))) return false;
      if (minDays && row.adDays < Number(minDays)) return false;
      if (minCost && row.d30.spend < Number(minCost)) return false;
      if (status !== "ALL" && row.status !== status) return false;
      if (tag !== "ALL" && !row.tags.includes(tag)) return false;
      if (adTag === "NONE" && row.adTag) return false;
      if (adTag !== "ALL" && adTag !== "NONE" && row.adTag !== adTag) return false;
      return true;
    });
    const value = (row: AdRow): string | number => {
      if (sort === "title") return row.title;
      if (sort === "trend") return { up: 2, flat: 1, down: 0, unknown: -1 }[row.direction];
      if (sort === "price") return row.sellingPrice ?? -1;
      const windowKey: WindowKey = sort.startsWith("d30") ? "d30" : sort.startsWith("d14") ? "d14" : "d7";
      const metric = sort.replace(/^d(30|14|7)/, "").toLowerCase() as MetricKey;
      const window = row[windowKey];
      if (metric === "spend") return window.spend;
      if (metric === "spct") return window.spendPct ?? -1;
      if (metric === "cv") return window.netRevenue;
      if (metric === "cpc") return window.cpc ?? -1;
      if (metric === "roas") return window.roas ?? -1;
      if (metric === "atc") return window.atc ?? -1;
      if (metric === "atcr") return window.atcRate ?? -1;
      if (metric === "chk") return window.checkoutRate ?? -1;
      return window.roas ?? -1;
    };
    return list.sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const cmp = typeof left === "string" ? left.localeCompare(String(right)) : Number(left) - Number(right);
      return dir === "asc" ? cmp : -cmp;
    });
  }, [source, search, minRoas, maxRoas, minDays, minCost, status, tag, adTag, sort, dir]);

  function toggle(key: SortKey) {
    if (sort === key) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setSort(key);
      setDir(key === "title" ? "asc" : "desc");
    }
  }

  function marker(key: SortKey) {
    if (sort !== key) return "";
    return dir === "asc" ? " \u2191" : " \u2193";
  }

  function exportCsv() {
    const csv = toCsv(
      filtered.map((row) => ({
        product: row.title,
        status: row.status,
        variants: row.variantCount,
        cost: row.cost ?? "",
        tag: row.adTag ?? "",
        tag_reason: row.adTagReason ?? "",
        selling_price: row.sellingPrice ?? "",
        price_max: row.priceMax ?? "",
        refunds: row.refunds,
        clicks: row.clicks,
        ctr: row.ctr ?? "",
        cpc: row.cpc ?? "",
        spend_30d: row.d30.spend,
        spend_pct_of_price_30d: row.d30.spendPct ?? "",
        cv_30d: row.d30.conversionValue,
        cpc_30d: row.d30.cpc ?? "",
        roas_30d: row.d30.roas ?? "",
        atc_30d: row.d30.atc ?? "",
        atc_rate_30d: row.d30.atcRate ?? "",
        checkout_rate_30d: row.d30.checkoutRate ?? "",
        clicks_30d: row.d30.clicks ?? "",
        impr_30d: row.d30.impressions,
        spend_14d: row.d14.spend,
        spend_pct_of_price_14d: row.d14.spendPct ?? "",
        cv_14d: row.d14.conversionValue,
        cpc_14d: row.d14.cpc ?? "",
        roas_14d: row.d14.roas ?? "",
        atc_14d: row.d14.atc ?? "",
        atc_rate_14d: row.d14.atcRate ?? "",
        checkout_rate_14d: row.d14.checkoutRate ?? "",
        clicks_14d: row.d14.clicks ?? "",
        impr_14d: row.d14.impressions,
        spend_7d: row.d7.spend,
        spend_pct_of_price_7d: row.d7.spendPct ?? "",
        cv_7d: row.d7.conversionValue,
        cpc_7d: row.d7.cpc ?? "",
        roas_7d: row.d7.roas ?? "",
        atc_7d: row.d7.atc ?? "",
        atc_rate_7d: row.d7.atcRate ?? "",
        checkout_rate_7d: row.d7.checkoutRate ?? "",
        clicks_7d: row.d7.clicks ?? "",
        impr_7d: row.d7.impressions,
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

  const groupHead =
    "sticky top-0 z-10 border-l border-border bg-card px-1.5 py-1.5 text-center text-[11px] font-semibold tracking-wide text-muted-foreground uppercase";
  const metricHead =
    "sticky top-8 z-10 bg-card px-1.5 py-1 text-right text-[10px] font-medium whitespace-nowrap text-muted-foreground cursor-pointer hover:text-foreground";

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input className="w-52" placeholder="Search title, SKU, tag" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Input className="w-28" placeholder="Min ROAS 7D" value={minRoas} onChange={(event) => setMinRoas(event.target.value)} inputMode="decimal" />
        <Input className="w-28" placeholder="Max ROAS 7D" value={maxRoas} onChange={(event) => setMaxRoas(event.target.value)} inputMode="decimal" />
        <Input className="w-28" placeholder="Min ad days" value={minDays} onChange={(event) => setMinDays(event.target.value)} inputMode="numeric" />
        <Input className="w-32" placeholder="Min 30D spend" value={minCost} onChange={(event) => setMinCost(event.target.value)} inputMode="decimal" />
        <select className="h-8 w-32 rounded-lg border border-input bg-transparent px-2 text-sm" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="ALL">Any status</option>
          <option>ACTIVE</option>
          <option>DRAFT</option>
          <option>ARCHIVED</option>
        </select>
        <select className="h-8 w-32 rounded-lg border border-input bg-transparent px-2 text-sm" value={tag} onChange={(event) => setTag(event.target.value)}>
          <option value="ALL">Any tag</option>
          {tags.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <Button variant="outline" onClick={exportCsv}>
          Export CSV
        </Button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by tag">
        <span className="text-xs text-muted-foreground">Tag</span>
        {(["ALL", "REMOVE", "IMPROVE", "ZOMBIE", "NONE"] as TagFilter[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={adTag === key}
            onClick={() => setAdTag(key)}
            className={`rounded-full px-3 py-1 text-xs ring-1 ${adTag === key ? "bg-primary text-primary-foreground ring-primary" : "bg-card text-foreground ring-foreground/20 hover:bg-muted"}`}
          >
            {key === "ALL" ? "All" : key === "NONE" ? "Untagged" : key} · {key === "ALL" ? source.length : key === "NONE" ? source.filter((r) => !r.adTag).length : source.filter((r) => r.adTag === key).length}
          </button>
        ))}
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        {filtered.length} products. Tags use lifetime spend and sales (ACTIVE products): REMOVE = 35%+ of price in spend with no sale, or ROAS under 2 after a sale; ZOMBIE = advertised 60+ days, under $10, no sale; IMPROVE = 25-35% of price in spend with no sale. Price is the lowest-priced variant (range below it when variants differ). Each window shows spend, spend as a % of that price, net, CPC, ROAS, WeTracked add-to-cart (count and rate vs clicks), and checkout rate. These are ad-attributed events, not all store traffic.{funnelProductLevel === false ? " Per-product conversion actions are not available from Google Ads, so product ATC columns show a dash; account totals are on Overview and Ad Performance." : ""} Hover a figure for impressions and Google CV. Trend compares 7-day ROAS with 30-day ROAS.
      </p>
      <div className="max-h-[70vh] overflow-auto rounded-xl ring-1 ring-border">
        <table className="w-full min-w-[2200px] table-fixed border-collapse text-xs">
          <colgroup>
            <col className="w-[14%]" />
            <col className="w-[16%]" />
            <col className="w-[5%]" />
            {WINDOWS.map((window) => (
              <Fragment key={window.key}>
                <col className="w-[3.2%]" />
                <col className="w-[2.8%]" />
                <col className="w-[3.2%]" />
                <col className="w-[2.8%]" />
                <col className="w-[3%]" />
                <col className="w-[2.6%]" />
                <col className="w-[2.6%]" />
                <col className="w-[2.6%]" />
              </Fragment>
            ))}
            <col className="w-[3.5%]" />
          </colgroup>
          <thead>
            <tr>
              <th
                rowSpan={2}
                className="sticky top-0 left-0 z-20 cursor-pointer bg-card px-2 py-1.5 text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
                onClick={() => toggle("title")}
              >
                Product{marker("title")}
              </th>
              <th
                rowSpan={2}
                className="sticky top-0 z-10 bg-card px-1.5 py-1.5 text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
              >
                Tag
              </th>
              <th
                rowSpan={2}
                className="sticky top-0 z-10 cursor-pointer bg-card px-1.5 py-1.5 text-right text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
                onClick={() => toggle("price")}
                title="Lowest-priced variant's current price"
              >
                Price{marker("price")}
              </th>
              {WINDOWS.map((window) => (
                <th key={window.key} colSpan={METRICS.length} className={groupHead}>
                  {window.label}
                </th>
              ))}
              <th
                rowSpan={2}
                className="sticky top-0 z-10 cursor-pointer border-l border-border bg-card px-1.5 py-1.5 text-right text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
                onClick={() => toggle("trend")}
              >
                Trend{marker("trend")}
              </th>
            </tr>
            <tr>
              {WINDOWS.flatMap((window) =>
                METRICS.map((metric, metricIndex) => {
                  const key = sortKeyFor(window.key, metric.key);
                  return (
                    <th
                      key={key}
                      className={`${metricHead} ${metricIndex === 0 ? "border-l border-border" : ""}`}
                      onClick={() => toggle(key)}
                    >
                      {metric.label}
                      {marker(key)}
                    </th>
                  );
                }),
              )}
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <Fragment key={row.id}>
                <tr className="border-t border-border/70 odd:bg-background/50">
                  <td className="sticky left-0 z-10 bg-card px-2 py-1">
                    <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(open === row.id ? null : row.id)} title={row.title}>
                      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded bg-primary/15 text-[9px] font-medium text-primary">
                        {row.productType.slice(0, 2)}
                      </span>
                      <span className="truncate font-medium text-foreground">{row.title}</span>
                    </button>
                  </td>
                  <td className="px-1.5 py-1 align-top" title={row.adTagAction ?? undefined}>
                    {row.adTag ? (
                      <>
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${TAG_STYLE[row.adTag]}`}>
                          {row.adTag}{row.adTag === "IMPROVE" ? "" : " (archive)"}
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-tight text-muted-foreground">{row.adTagReason}</span>
                        {canArchiveTag(row.adTag) && row.adTagReason && row.status === "ACTIVE" ? (
                          <ArchiveButton productId={row.id} title={row.title} tag={row.adTag} reason={row.adTagReason} />
                        ) : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-1.5 py-1 text-right font-mono tabular-nums" title={row.priceMax != null && row.sellingPrice != null && row.priceMax > row.sellingPrice ? `Variants ${usd(row.sellingPrice)} to ${usd(row.priceMax)}` : "Lowest-priced variant"}>
                    {row.sellingPrice == null ? "—" : usdShort(row.sellingPrice)}
                    {row.priceMax != null && row.sellingPrice != null && row.priceMax > row.sellingPrice ? (
                      <span className="block text-[10px] text-muted-foreground">to {usdShort(row.priceMax)}</span>
                    ) : null}
                  </td>
                  {WINDOWS.map((window) => (
                    <WindowCells key={window.key} window={row[window.key]} funnelProductLevel={funnelProductLevel} />
                  ))}
                  <td className="border-l border-border px-1.5 text-right">
                    <Direction value={row.direction} />
                  </td>
                </tr>
                {open === row.id ? (
                  <tr className="bg-muted/40">
                    <td colSpan={3 + WINDOWS.length * METRICS.length + 1} className="px-3 py-2 text-[11px] text-muted-foreground">
                      <p className="mb-1">
                        {row.status} · {row.variantCount} variants · cost {row.cost == null ? "—" : usd(row.cost)} · refunds {usdShort(row.refunds)}
                        {` · 30D ${row.d30.impressions.toLocaleString("en-US")} impr, ${row.d30.clicks ?? row.clicks} clicks`}
                        {` · 14D ${row.d14.impressions.toLocaleString("en-US")} impr`}
                        {` · 7D ${row.d7.impressions.toLocaleString("en-US")} impr`}
                      </p>
                      {row.variants.map((variant) => (
                        <span key={variant.sku} className="mr-4 font-mono">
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

function windowTip(window: Window) {
  const parts = [
    `Net ${usdShort(window.netRevenue)}`,
    `Google CV ${usdShort(window.conversionValue)}`,
    window.platformRoas == null ? "Platform ROAS —" : `Platform ROAS ${window.platformRoas.toFixed(2)}`,
    window.cpc == null ? "CPC —" : `CPC ${usd(window.cpc)}`,
    `${window.impressions.toLocaleString("en-US")} impressions`,
  ];
  if (window.clicks != null) parts.push(`${window.clicks.toLocaleString("en-US")} clicks`);
  if (window.atc != null) parts.push(`ATC ${eventsText(window.atc)}`);
  if (window.checkouts != null) parts.push(`Checkouts ${eventsText(window.checkouts)}`);
  return parts.join(" · ");
}

function WindowCells({ window, funnelProductLevel }: { window: Window; funnelProductLevel?: boolean | null }) {
  const tip = windowTip(window);
  const funnel = funnelProductLevel === true;
  return (
    <>
      <td className="border-l border-border px-1 py-1 text-right font-mono tabular-nums" title={tip}>
        {usdShort(window.spend)}
      </td>
      <td className="px-1 py-1 text-right font-mono tabular-nums" title={`${tip} · spend as % of selling price`}>
        {window.spendPct == null ? "—" : `${window.spendPct.toFixed(0)}%`}
      </td>
      <td className="px-1 py-1 text-right font-mono tabular-nums" title={tip}>
        {usdShort(window.netRevenue)}
      </td>
      <td className="px-1 py-1 text-right font-mono tabular-nums" title={tip}>
        {window.cpc == null ? "—" : usd(window.cpc)}
      </td>
      <td className="p-0 text-right align-middle" title={tip}>
        <RoasCell value={window.roas} />
      </td>
      <td className="px-1 py-1 text-right font-mono tabular-nums" title={funnel ? `${tip} · WeTracked add to cart` : "Per-product add to cart is not available"}>
        {funnel ? eventsText(window.atc ?? 0) : "—"}
      </td>
      <td className="px-1 py-1 text-right font-mono tabular-nums" title={funnel ? "Add to cart / clicks" : "Per-product add to cart is not available"}>
        {funnel && window.atcRate != null ? pct(window.atcRate * 100) : "—"}
      </td>
      <td className="px-1 py-1 text-right font-mono tabular-nums" title={funnel ? "Begin checkout / clicks" : "Per-product checkout is not available"}>
        {funnel && window.checkoutRate != null ? pct(window.checkoutRate * 100) : "—"}
      </td>
    </>
  );
}


function emptyWindow(): Window {
  return { spend: 0, conversionValue: 0, netRevenue: 0, impressions: 0, clicks: 0, roas: null, platformRoas: null, cpc: null, spendPct: null, atc: 0, checkouts: 0, atcRate: null, checkoutRate: null };
}

/** Owner-only preview row so the Archive button and confirm dialog can be checked when no live REMOVE/ZOMBIE products exist. Not a real product. */
function previewArchiveRow(): AdRow {
  return {
    id: "preview-archive-fixture",
    title: "Preview fixture (not a live product)",
    status: "ACTIVE",
    productType: "Preview",
    tags: [],
    adDays: 5,
    variantCount: 1,
    variants: [{ sku: "PREVIEW", title: "Default", price: 99.99, landedCost: null }],
    cost: null,
    sellingPrice: 99.99,
    priceMax: 99.99,
    refunds: 0,
    clicks: 0,
    ctr: null,
    cpc: null,
    d7: emptyWindow(),
    d14: emptyWindow(),
    d30: emptyWindow(),
    direction: "unknown",
    adTag: "REMOVE",
    adTagReason: "$40.00 spend = 40% of $99.99, 0 sales",
    adTagAction: "Archive",
    lifeSpend: 40,
    lifeSales: 0,
  };
}
