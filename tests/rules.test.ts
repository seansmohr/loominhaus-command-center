import { describe, expect, it } from "vitest";
import { breakEvenRoas, compareAtFor, compareAtShare, evaluateProduct, isZombieProduct, roundUpTo99, type RuleInput } from "@/lib/product-rules";
import { DEFAULT_RULES } from "@/lib/rule-settings";
import { fillTemplate, parseKeywordPlannerExport, parseRomasTitle, parseVolume } from "@/lib/title-rename";
import { queueDecision } from "@/lib/approvals";
import { lifetimeSalesByProduct } from "@/lib/product-rules-run";

function product(overrides: Partial<RuleInput>): RuleInput {
  return {
    id: "p",
    title: "Test",
    status: "ACTIVE",
    variants: [{ id: "v", shopifyVariantId: "1", title: "Default", price: 100, compareAtPrice: null, landedCost: null }],
    spend: 0,
    clicks: 0,
    impressions: 0,
    sales: 0,
    units: 0,
    netRevenue: 0,
    cogs: 0,
    ...overrides,
  };
}

describe("Jarne daily product rules", () => {
  it("rounds compare-at up to .99", () => {
    expect(roundUpTo99(495.7)).toBe(495.99);
    expect(roundUpTo99(495.99)).toBe(495.99);
    expect(compareAtFor(346.99, 30)).toBe(495.99);
    expect(compareAtFor(49.99, 50)).toBe(99.99);
  });
  it("REMOVE at 35% spend with no sale, IMPROVE at 25%", () => {
    expect(evaluateProduct(product({ spend: 35 }), DEFAULT_RULES).rule).toBe("remove");
    expect(evaluateProduct(product({ spend: 34.99 }), DEFAULT_RULES).rule).toBe("improve");
    expect(evaluateProduct(product({ spend: 25 }), DEFAULT_RULES).rule).toBe("improve");
    expect(evaluateProduct(product({ spend: 24 }), DEFAULT_RULES).rule).toBeNull();
  });
  it("8 clicks with no sale adds a 30% compare-at unless one is already there", () => {
    const e = evaluateProduct(product({ spend: 5, clicks: 8 }), DEFAULT_RULES);
    expect(e.rule).toBe("compare_at_30");
    expect(e.compareAt[0].compareAt).toBe(142.99);
    const already = product({ spend: 5, clicks: 8, variants: [{ id: "v", shopifyVariantId: "1", title: "D", price: 100, compareAtPrice: 150, landedCost: null }] });
    expect(evaluateProduct(already, DEFAULT_RULES).rule).toBeNull();
  });
  it("archives after a sale when ROAS < 2, and never flags a profitable product", () => {
    const low = product({ spend: 32.51, sales: 1, netRevenue: 31.99, cogs: 38.26 });
    expect(evaluateProduct(low, DEFAULT_RULES).rule).toBe("archive_low_roas");
    const winner = product({ spend: 50.76, sales: 2, netRevenue: 1031.98, cogs: 396.72 });
    const w = evaluateProduct(winner, DEFAULT_RULES);
    expect(w.profitable).toBe(true);
    expect(w.rule).toBeNull();
    const fiveSales = product({ spend: 400, sales: 5, netRevenue: 900, cogs: 500 });
    expect(evaluateProduct(fiveSales, DEFAULT_RULES).rule).toBe("compare_at_50");
  });
  it("skips drafts and computes break-even and compare-at share", () => {
    expect(evaluateProduct(product({ status: "DRAFT", spend: 90 }), DEFAULT_RULES).rule).toBeNull();
    expect(breakEvenRoas(1031.98, 396.72)).toBeCloseTo(1.6245, 3);
    expect(breakEvenRoas(31.99, 38.26)).toBeNull();
    const share = compareAtShare([
      { status: "ACTIVE", variants: [{ price: 10, compareAtPrice: 20 }] },
      { status: "ACTIVE", variants: [{ price: 10, compareAtPrice: null }] },
      { status: "DRAFT", variants: [{ price: 10, compareAtPrice: 20 }] },
    ]);
    expect(share.pct).toBe(50);
  });
  it("zombie needs 60 advertised days, under $10 and no sale", () => {
    expect(isZombieProduct({ status: "ACTIVE", advertisedDays: 60, spend: 9.99, sales: 0 }, DEFAULT_RULES)).toBe(true);
    expect(isZombieProduct({ status: "ACTIVE", advertisedDays: 59, spend: 0, sales: 0 }, DEFAULT_RULES)).toBe(false);
    expect(isZombieProduct({ status: "ACTIVE", advertisedDays: 90, spend: 10, sales: 0 }, DEFAULT_RULES)).toBe(false);
  });
  it("counts lifetime sales only for paid, non-refunded lines", () => {
    const map = lifetimeSalesByProduct(
      [{ id: "dani", variants: [{ sku: "SKUWALL0820" }] }, { id: "fleur", variants: [{ sku: "F" }] }],
      [
        { lines: [{ sku: "SKUWALL0820", price: 312.5, quantity: 2, refunded: 0, cogs: 96.61 }] },
        { lines: [{ sku: "F", price: 38.99, quantity: 1, refunded: 38.99, cogs: 0 }] },
        { lines: [{ sku: "SKUWALL0820", price: 0, quantity: 1, refunded: 0, cogs: 0 }] },
      ],
    );
    expect(map.get("dani")?.sales).toBe(1);
    expect(map.get("dani")?.cogs).toBeCloseTo(193.22, 2);
    expect(map.get("fleur")?.sales).toBe(0);
  });
});

describe("Title Rename", () => {
  it("parses a Keyword Planner export", () => {
    const text = "Keyword Stats 2026-12-03 at 10_00_00\nDecember 1, 2025 - November 30, 2026\nKeyword\tCurrency\tAvg. monthly searches\tCompetition\nwall sconce\tUSD\t49500\tHigh\nvanity light\tUSD\t1K – 10K\tHigh\n";
    const rows = parseKeywordPlannerExport(text);
    expect(rows[0]).toMatchObject({ keyword: "wall sconce", volume: 49500 });
    expect(rows[1].volume).toBe(1000);
    expect(parseVolume("12,100")).toBe(12100);
    const csv = 'Keyword,Avg. monthly searches,Competition\n"bathroom vanity light","22,200",High\n';
    expect(parseKeywordPlannerExport(csv)[0].volume).toBe(22200);
  });
  it("keeps Romas format and the word cap", () => {
    const parts = parseRomasTitle("Dani Double Tube Sconce for Vanities with Alabaster");
    expect(parts).toMatchObject({ name: "Dani", descriptor: "Double Tube Sconce", useCase: "Vanities", usp: "Alabaster" });
    const title = fillTemplate("{name} {adjective} {keyword} for {useCase} with {usp}", { name: "Dani", adjective: "Double Tube", keyword: "wall sconce", useCase: "Vanities", usp: "Alabaster" }, 8);
    expect(title).toBe("Dani Double Tube Wall Sconce for Vanities"); // 9 words would break the 8-word cap, so the USP drops first
    const short = fillTemplate("{name} {adjective} {keyword} for {useCase} with {usp}", { name: "Dani", adjective: "Double Tube", keyword: "bathroom vanity light", useCase: "Vanities", usp: "Alabaster" }, 8);
    expect(short).toBe("Dani Double Tube Bathroom Vanity Light with Alabaster");
  });
});

describe("approval queue", () => {
  it("approve queues for Build and never writes", () => {
    const r = queueDecision({ status: "pending", type: "title", proposedValue: "A", payload: { options: [{ title: "A" }, { title: "B" }] } }, { action: "approve", option: 1 });
    expect(r.ok && r.patch.status).toBe("approved");
    expect(r.ok && r.patch.proposedValue).toBe("B");
    const done = queueDecision({ status: "approved", type: "rule", proposedValue: "x" }, { action: "approve" });
    expect(done.ok).toBe(false);
  });
});
