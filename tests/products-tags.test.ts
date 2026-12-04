import { describe, expect, it } from "vitest";
import { adTagFor, compareAtRecommendation, discountShare, formatDiscountShare, openCompareAtRows, shareFillRows, type ShareFillInput, type TagInput } from "@/lib/product-tags";
import { snapshotDue, type ProductsSnapshot } from "@/lib/product-snapshot";
import { lifetimeSalesByProduct } from "@/lib/product-rules-run";
import { DEFAULT_RULES } from "@/lib/rule-settings";

const tag = (o: Partial<TagInput>) =>
  adTagFor({ status: "ACTIVE", spend: 0, sales: 0, netRevenue: 0, price: 100, adDays: 5, ...o }, DEFAULT_RULES);

describe("ads tags", () => {
  it("REMOVE at 35% of price with no sale, IMPROVE from 25%", () => {
    expect(tag({ spend: 35 }).tag).toBe("REMOVE");
    expect(tag({ spend: 62, price: 163.99 }).reason).toBe("$62.00 spend = 38% of $163.99, 0 sales");
    expect(tag({ spend: 34.99 }).tag).toBe("IMPROVE");
    expect(tag({ spend: 25 }).tag).toBe("IMPROVE");
    expect(tag({ spend: 24.99 }).tag).toBeNull();
  });
  it("REMOVE when ROAS is under 2 after a sale", () => {
    expect(tag({ spend: 100, sales: 1, netRevenue: 199 }).tag).toBe("REMOVE");
    expect(tag({ spend: 100, sales: 1, netRevenue: 200 }).tag).toBeNull();
    expect(tag({ spend: 0, sales: 1, netRevenue: 100 }).tag).toBeNull();
  });
  it("ZOMBIE needs 60 days, under $10, no sale; REMOVE and IMPROVE lose to nothing but REMOVE wins", () => {
    expect(tag({ spend: 9.99, adDays: 60, price: 500 }).tag).toBe("ZOMBIE");
    expect(tag({ spend: 10, adDays: 90, price: 500 }).tag).toBeNull();
    expect(tag({ spend: 5, adDays: 59, price: 500 }).tag).toBeNull();
    expect(tag({ spend: 9, adDays: 61, sales: 1, netRevenue: 500, price: 500 }).tag).toBeNull();
    // cheap product: 9 spend is 30% of $30, a zombie outranks improve
    expect(tag({ spend: 9, adDays: 61, price: 30 }).tag).toBe("ZOMBIE");
    // and remove outranks zombie
    expect(tag({ spend: 9, adDays: 61, price: 20 }).tag).toBe("REMOVE");
  });
  it("only tags active products", () => {
    expect(tag({ spend: 90, status: "DRAFT" }).tag).toBeNull();
    expect(tag({ spend: 90, status: "ARCHIVED" }).tag).toBeNull();
  });
});

const rec = (o: Partial<Parameters<typeof compareAtRecommendation>[0]>) =>
  compareAtRecommendation(
    { id: "p", title: "T", status: "ACTIVE", variants: [{ price: 100, compareAtPrice: null }], sales: 0, clicks: 0, spend: 0, ...o },
    DEFAULT_RULES,
  );

describe("compare-at recommendations", () => {
  it("highest tier wins and says which rule fired", () => {
    expect(rec({})).toBeNull();
    expect(rec({ clicks: 7 })).toBeNull();
    expect(rec({ clicks: 8 })?.rule).toBe("clicks_30");
    expect(rec({ sales: 1, clicks: 20 })?.rule).toBe("sale_30");
    expect(rec({ sales: 4 })?.rule).toBe("sale_30");
    expect(rec({ sales: 5 })?.rule).toBe("sales_50");
  });
  it("30% means price / 0.7 and 50% means price / 0.5, rounded to .99", () => {
    expect(rec({ clicks: 8 })?.recommendedCompareAt).toBe(142.99);
    expect(rec({ sales: 5 })?.recommendedCompareAt).toBe(200.99);
    expect(rec({ sales: 2, variants: [{ price: 346.99, compareAtPrice: null }] })?.recommendedCompareAt).toBe(495.99);
  });
  it("marks already set when current compare-at is equal or higher", () => {
    expect(rec({ clicks: 8, variants: [{ price: 100, compareAtPrice: 142.99 }] })?.alreadySet).toBe(true);
    expect(rec({ clicks: 8, variants: [{ price: 100, compareAtPrice: 200 }] })?.alreadySet).toBe(true);
    expect(rec({ clicks: 8, variants: [{ price: 100, compareAtPrice: 120 }] })?.alreadySet).toBe(false);
    expect(rec({ clicks: 8, variants: [{ price: 100, compareAtPrice: 100 }] })?.currentCompareAt).toBeNull();
  });
  it("skips non-active products", () => {
    expect(rec({ status: "DRAFT", sales: 5 })).toBeNull();
  });
});

describe("daily snapshot schedule", () => {
  const snap = (day: string) => ({ day }) as ProductsSnapshot;
  it("is due at or after 7 AM PT when today has no snapshot", () => {
    expect(snapshotDue(null, new Date("2026-12-04T14:59:00Z"))).toBe(false); // 6:59 AM PT
    expect(snapshotDue(null, new Date("2026-12-04T15:00:00Z"))).toBe(true); // 7:00 AM PT
    expect(snapshotDue(snap("2026-12-03"), new Date("2026-12-04T16:00:00Z"))).toBe(true);
    expect(snapshotDue(snap("2026-12-04"), new Date("2026-12-04T16:00:00Z"))).toBe(false);
  });
});

describe("lifetime sales exclude test and voided orders", () => {
  it("counts only real paid orders", () => {
    const products = [{ id: "a", variants: [{ sku: "A1" }] }];
    const line = { sku: "A1", price: 50, quantity: 1, refunded: 0 };
    const map = lifetimeSalesByProduct(products, [
      { lines: [line] },
      { isTest: true, lines: [line] },
      { financialStatus: "VOIDED", lines: [line] },
      { lines: [{ ...line, price: 0 }] },
      { lines: [{ ...line, refunded: 50 }] },
    ]);
    expect(map.get("a")?.sales).toBe(1);
  });
});


describe("Products tab hides already-set compare-ats", () => {
  it("keeps only rows that still need a compare-at added or raised", () => {
    const rows = [
      rec({ clicks: 8, variants: [{ price: 100, compareAtPrice: 120 }] })!,
      rec({ clicks: 8, variants: [{ price: 100, compareAtPrice: 200 }] })!,
      rec({ sales: 5, variants: [{ price: 70, compareAtPrice: null }] })!,
    ];
    const open = openCompareAtRows(rows);
    expect(open).toHaveLength(2);
    expect(open.every((row) => !row.alreadySet)).toBe(true);
  });
});


const fillInput = (o: Partial<ShareFillInput> & { id: string; title: string }): ShareFillInput => ({
  status: "ACTIVE",
  variants: [{ price: 100, compareAtPrice: null }],
  sales: 0,
  clicks: 0,
  spend: 0,
  netRevenue: 0,
  adDays: 5,
  ...o,
});

describe("discount share band and share-fill recommendations", () => {
  it("formats the header metric and flags under 30% or over 40%", () => {
    const products = [
      ...Array.from({ length: 5 }, (_, i) => ({ status: "ACTIVE", variants: [{ price: 100, compareAtPrice: 142.99 }] })),
      ...Array.from({ length: 63 }, () => ({ status: "ACTIVE", variants: [{ price: 100, compareAtPrice: null }] })),
    ];
    const low = discountShare(products, DEFAULT_RULES);
    expect(low).toMatchObject({ active: 68, withCompareAt: 5, band: "low", target: 35, targetCount: 24 });
    expect(formatDiscountShare(low)).toBe("Discounted: 5 of 68 (7%)");

    const mid = [
      ...Array.from({ length: 24 }, () => ({ status: "ACTIVE", variants: [{ price: 100, compareAtPrice: 142.99 }] })),
      ...Array.from({ length: 44 }, () => ({ status: "ACTIVE", variants: [{ price: 100, compareAtPrice: null }] })),
    ];
    expect(discountShare(mid, DEFAULT_RULES).band).toBe("ok");
    expect(formatDiscountShare(discountShare(mid, DEFAULT_RULES))).toBe("Discounted: 24 of 68 (35%)");

    const high = Array.from({ length: 10 }, () => ({ status: "ACTIVE", variants: [{ price: 100, compareAtPrice: 142.99 }] }));
    expect(discountShare(high, DEFAULT_RULES).band).toBe("high");
  });

  it("lists top non-discounted performers until about 35% and skips REMOVE and ZOMBIE", () => {
    const inputs: ShareFillInput[] = [
      fillInput({ id: "keep", title: "Already discounted", variants: [{ price: 100, compareAtPrice: 142.99 }] }),
      fillInput({ id: "salesy", title: "Has a sale", sales: 1, clicks: 2 }),
      fillInput({ id: "clicky", title: "Many clicks", clicks: 6 }),
      fillInput({ id: "remove", title: "REMOVE me", spend: 40 }),
      fillInput({ id: "zombie", title: "Zombie", spend: 5, adDays: 60, variants: [{ price: 200, compareAtPrice: null }] }),
      fillInput({ id: "quiet", title: "No data yet", clicks: 0 }),
    ];
    // 1 of 6 active is 17% — under 30%. Target 35% of 6 = 2, so need 1 more.
    const rows = shareFillRows(inputs, [], DEFAULT_RULES);
    expect(rows.map((r) => r.id)).toEqual(["salesy"]);
    expect(rows[0]?.rule).toBe("share_30");
    expect(rows[0]?.recommendedCompareAt).toBe(142.99);
    expect(rows[0]?.alreadySet).toBe(false);
    expect(rows.some((r) => r.id === "remove" || r.id === "zombie")).toBe(false);
  });

  it("does not add share-fill rows when open sale/click recs already cover the gap, or when share is in band", () => {
    const discounted = fillInput({ id: "d", title: "D", variants: [{ price: 100, compareAtPrice: 142.99 }] });
    const extra = fillInput({ id: "e", title: "E", clicks: 8 });
    const rest = Array.from({ length: 4 }, (_, i) => fillInput({ id: `p${i}`, title: `P${i}` }));
    // 1 of 6 discounted; an open 8-click rec covers the remaining slot to reach target 2.
    const existing = [compareAtRecommendation(extra, DEFAULT_RULES)!];
    expect(existing[0]?.alreadySet).toBe(false);
    expect(shareFillRows([discounted, extra, ...rest], existing, DEFAULT_RULES)).toEqual([]);

    const ok = [
      ...Array.from({ length: 24 }, (_, i) => fillInput({ id: `d${i}`, title: `D${i}`, variants: [{ price: 100, compareAtPrice: 142.99 }] })),
      ...Array.from({ length: 44 }, (_, i) => fillInput({ id: `n${i}`, title: `N${i}`, clicks: 3 })),
    ];
    expect(shareFillRows(ok, [], DEFAULT_RULES)).toEqual([]);
  });
});
