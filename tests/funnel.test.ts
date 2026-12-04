import { describe, expect, it } from "vitest";
import {
  classifyWeTrackedAction,
  toConversionRows,
  aggregateFunnelByDate,
  aggregateFunnelByOffer,
  sumFunnelInRange,
  eventRate,
  customerConversionGaql,
  shoppingConversionGaql,
} from "@/lib/google-ads-core";

describe("WeTracked conversion actions", () => {
  it("classifies only WeTracked action names", () => {
    expect(classifyWeTrackedAction("Add to cart(wetracked.io)")).toBe("atc");
    expect(classifyWeTrackedAction("Begin checkout(wetracked.io)")).toBe("checkout");
    expect(classifyWeTrackedAction("Purchase(wetracked.io)")).toBe("purchase");
    expect(classifyWeTrackedAction("Pageview (wetracked.io)")).toBe("pageview");
    expect(classifyWeTrackedAction("Add to cart")).toBeNull();
    expect(classifyWeTrackedAction("Purchases")).toBeNull();
  });
  it("aggregates account and product rows, including fractional all_conversions", () => {
    const raw = [
      { segments: { date: "2026-11-20", conversionActionName: "Add to cart(wetracked.io)" }, metrics: { allConversions: "6" } },
      { segments: { date: "2026-11-25", conversionActionName: "Add to cart(wetracked.io)" }, metrics: { allConversions: 5 } },
      { segments: { date: "2026-11-25", conversionActionName: "Begin checkout(wetracked.io)" }, metrics: { allConversions: 5 } },
      { segments: { date: "2026-11-25", conversionActionName: "Purchase(wetracked.io)" }, metrics: { allConversions: 5 } },
      { segments: { date: "2026-11-25", conversionActionName: "Pageview (wetracked.io)" }, metrics: { allConversions: 223.5 } },
      { segments: { date: "2026-11-25", conversionActionName: "Other" }, metrics: { allConversions: 99 } },
    ];
    const byDate = aggregateFunnelByDate(toConversionRows(raw));
    const d30 = sumFunnelInRange(byDate, "2026-11-05", "2026-12-04");
    expect(d30).toEqual({ atc: 11, checkouts: 5, purchases: 5, pageviews: 223.5 });
    expect(eventRate(11, 200)).toBeCloseTo(0.055);
    expect(eventRate(11, 0)).toBeNull();
  });
  it("rolls product-level conversions into 7/14/30/life windows", () => {
    const rows = toConversionRows([
      { segments: { date: "2026-12-01", productItemId: "SKU1", conversionActionName: "Add to cart(wetracked.io)" }, metrics: { allConversions: 2 } },
      { segments: { date: "2026-11-01", productItemId: "SKU1", conversionActionName: "Add to cart(wetracked.io)" }, metrics: { allConversions: 3 } },
    ]);
    const map = aggregateFunnelByOffer(rows, "2026-12-04");
    const sku = map.get("SKU1")!;
    expect(sku.d7.atc).toBe(2);
    expect(sku.d30.atc).toBe(2);
    expect(sku.life.atc).toBe(5);
  });
  it("builds GAQL with conversion_action_name and all_conversions", () => {
    expect(customerConversionGaql("2026-12-04")).toContain("segments.conversion_action_name");
    expect(customerConversionGaql("2026-12-04")).toContain("metrics.all_conversions");
    expect(customerConversionGaql("2026-12-04")).toContain("FROM customer");
    expect(shoppingConversionGaql("2026-12-04")).toContain("segments.product_item_id");
    expect(shoppingConversionGaql("2026-12-04")).toContain("FROM shopping_performance_view");
  });
});
