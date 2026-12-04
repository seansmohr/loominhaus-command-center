"use client";

import { useMemo, useState } from "react";
import { usd } from "@/lib/format";
import { COMPARE_AT_RULE_LABELS, type CompareAtRow } from "@/lib/product-tags";

type Filter = "all" | "sale_30" | "clicks_30" | "sales_50" | "set" | "todo";

const CHIPS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "sale_30", label: "30% via sale" },
  { key: "clicks_30", label: "30% via clicks" },
  { key: "sales_50", label: "50%" },
  { key: "set", label: "Already set" },
  { key: "todo", label: "Not set yet" },
];

export function ProductsTable({ rows }: { rows: CompareAtRow[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const count = (key: Filter) => rows.filter((r) => matches(r, key)).length;
  const shown = useMemo(() => rows.filter((r) => matches(r, filter)), [rows, filter]);
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter by rule">
        {CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => setFilter(chip.key)}
            aria-pressed={filter === chip.key}
            className={`rounded-full px-3 py-1 text-xs ring-1 ${filter === chip.key ? "bg-primary text-primary-foreground ring-primary" : "bg-card text-foreground ring-foreground/20 hover:bg-muted"}`}
          >
            {chip.label} · {count(chip.key)}
          </button>
        ))}
      </div>
      <div className="overflow-auto rounded-xl ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              {["Product", "Price", "Current compare-at", "Recommended", "Rule", "Sales", "Clicks", "Status"].map((h, i) => (
                <th key={h} className={`px-2 py-2 ${i === 0 || i >= 4 && i !== 5 && i !== 6 ? "text-left" : "text-right"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-t border-border/60">
                <td className="px-2 py-1.5 font-medium">{r.title}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  {usd(r.price)}
                  {r.priceMax != null && r.priceMax > r.price ? <span className="block text-[10px] text-muted-foreground">to {usd(r.priceMax)}</span> : null}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">{r.currentCompareAt == null ? "None" : usd(r.currentCompareAt)}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  {usd(r.recommendedCompareAt)}
                  <span className="block text-[10px] text-muted-foreground">{r.discountPct}% off display</span>
                </td>
                <td className="px-2 py-1.5 text-xs" title={r.reason}>{COMPARE_AT_RULE_LABELS[r.rule]}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">{r.sales}</td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">{r.clicks}</td>
                <td className="px-2 py-1.5 text-xs">
                  {r.alreadySet ? (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">Already set</span>
                  ) : (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">Recommend</span>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 ? (
              <tr><td colSpan={8} className="px-2 py-4 text-sm text-muted-foreground">No products match this filter.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function matches(r: CompareAtRow, key: Filter): boolean {
  if (key === "all") return true;
  if (key === "set") return r.alreadySet;
  if (key === "todo") return !r.alreadySet;
  return r.rule === key;
}
