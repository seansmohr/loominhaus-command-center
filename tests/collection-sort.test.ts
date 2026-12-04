import { describe, expect, it } from "vitest";
import {
  discountPct,
  isDiscountedActive,
  isOriginalFive,
  movesFor,
  plannedOrder,
  webhookNeedsCollectionSort,
  type SortProduct,
} from "@/lib/collection-sort";

const product = (
  title: string,
  opts: { status?: string; price?: string; compare?: string | null; id?: string } = {},
): SortProduct => ({
  id: opts.id ?? title,
  title,
  handle: title.toLowerCase().replace(/\s+/g, "-"),
  status: opts.status ?? "ACTIVE",
  variants: [{ price: opts.price ?? "100.00", compareAtPrice: opts.compare ?? null }],
});

describe("collection sort helpers", () => {
  it("reads discounts when Shopify returns variants as a connection", () => {
    const wrapped = {
      id: "dani",
      title: "Dani Double Tube Sconce",
      handle: "dani",
      status: "ACTIVE",
      variants: { nodes: [{ price: "346.99", compareAtPrice: "532.99" }] },
    } as unknown as SortProduct;
    expect(discountPct(wrapped)).toBeCloseTo(34.9, 1);
    expect(isDiscountedActive(wrapped)).toBe(true);
  });

  it("treats a product as discounted only when an active variant compare-at is above price", () => {
    expect(discountPct(product("Dani", { price: "346.99", compare: "532.99" }))).toBeCloseTo(34.9, 1);
    expect(isDiscountedActive(product("Dani", { price: "346.99", compare: "532.99" }))).toBe(true);
    expect(isDiscountedActive(product("Dani", { price: "346.99", compare: "346.99" }))).toBe(false);
    expect(isDiscountedActive(product("Dani", { price: "346.99", compare: null }))).toBe(false);
    expect(isDiscountedActive(product("Gloria", { status: "ARCHIVED", price: "59.99", compare: "119.99" }))).toBe(false);
    expect(isDiscountedActive(product("Ambra", { price: "80.00", compare: "120.00" }))).toBe(true);
    expect(isDiscountedActive(product("Ambra", { price: "80.00", compare: null }))).toBe(false);
  });

  it("recognizes the original-five first names, not archived Nalu", () => {
    expect(isOriginalFive("Ambra Travertine Low Profile Flush Mount Ceiling Light")).toBe(true);
    expect(isOriginalFive("Kova Handwoven Bamboo Pendant Light for Dining Room")).toBe(true);
    expect(isOriginalFive("Sora Travertine Wall Sconce Rotating Bedside Reading Light")).toBe(true);
    expect(isOriginalFive("Elara Alabaster Stone Up Down Wall Sconce")).toBe(true);
    expect(isOriginalFive("Nalu Handwoven Bamboo Flush Mount Ceiling Light")).toBe(false);
    expect(isOriginalFive("Dani Double Tube Sconce for Vanities with Alabaster")).toBe(false);
  });

  it("puts discounted products first by % off, then the rest, non-discounted original-four last", () => {
    const current = [
      product("Simone"),
      product("Odette", { price: "177.99", compare: "272.99" }),
      product("Elara"),
      product("Dani", { price: "346.99", compare: "532.99" }),
      product("Amelie", { price: "173.99", compare: "249.99" }),
      product("Sora"),
      product("Gloria", { status: "ARCHIVED", price: "59.99", compare: "119.99" }),
    ];
    const planned = plannedOrder(current).map((row) => row.title);
    expect(planned).toEqual(["Dani", "Odette", "Amelie", "Simone", "Elara", "Sora", "Gloria"]);
  });

  it("puts discounted original-four products with the other discounted items, not at the end", () => {
    const current = [
      product("Simone"),
      product("Kova", { price: "77.99", compare: "111.99" }),
      product("Odette", { price: "177.99", compare: "272.99" }),
      product("Elara"),
      product("Dani", { price: "346.99", compare: "532.99" }),
      product("Ambra", { price: "89.99", compare: "128.99" }),
      product("Sora"),
    ];
    // Dani ~34.9%, Odette ~34.8%, Kova ~30.4%, Ambra ~30.2%, then Simone, then Elara and Sora
    expect(plannedOrder(current).map((row) => row.title)).toEqual([
      "Dani",
      "Odette",
      "Kova",
      "Ambra",
      "Simone",
      "Elara",
      "Sora",
    ]);
  });

  it("keeps existing order when discount percentages tie", () => {
    const current = [
      product("Seraphine", { price: "137.99", compare: "197.99" }),
      product("Genevieve", { price: "257.99", compare: "369.99" }),
    ];
    expect(discountPct(current[0])!.toFixed(1)).toBe(discountPct(current[1])!.toFixed(1));
    expect(plannedOrder(current).map((row) => row.title)).toEqual(["Seraphine", "Genevieve"]);
  });

  it("emits only the moves that change position", () => {
    const current = ["Simone", "Dani", "Odette", "Elara"];
    const desired = ["Dani", "Odette", "Simone", "Elara"];
    expect(movesFor(current, desired)).toEqual([
      { id: "Dani", newPosition: "0" },
      { id: "Odette", newPosition: "1" },
    ]);
    expect(movesFor(desired, desired)).toEqual([]);
  });

  it("schedules a reorder for publishes and discounted updates, not drafts", () => {
    expect(webhookNeedsCollectionSort("products/create", { status: "active" })).toBe(true);
    expect(webhookNeedsCollectionSort("products/publish", { status: "active" })).toBe(true);
    expect(
      webhookNeedsCollectionSort("products/update", {
        status: "active",
        published_at: "2020-01-01T00:00:00Z",
        variants: [{ price: "10.00", compare_at_price: "20.00" }],
      }),
    ).toBe(true);
    expect(
      webhookNeedsCollectionSort("products/update", {
        status: "draft",
        variants: [{ price: "10.00", compare_at_price: "20.00" }],
      }),
    ).toBe(false);
    expect(
      webhookNeedsCollectionSort("products/update", {
        status: "active",
        published_at: "2020-01-01T00:00:00Z",
        variants: [{ price: "10.00", compare_at_price: null }],
      }),
    ).toBe(false);
    expect(
      webhookNeedsCollectionSort("products/update", {
        status: "active",
        published_at: new Date().toISOString(),
        variants: [{ price: "10.00", compare_at_price: null }],
      }),
    ).toBe(true);
  });
});
