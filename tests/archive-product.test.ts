import { describe, expect, it, vi } from "vitest";
import { archiveConfirmCopy, canArchiveTag, MISSING_WRITE_PRODUCTS } from "@/lib/archive-copy";
import { archiveTaggedProduct, type ArchiveDeps } from "@/lib/archive-product";
import { MockShopifyClient } from "@/lib/shopify";

const product = {
  id: "p1",
  storeId: "s1",
  title: "Nalu Handwoven Bamboo Flush Mount Ceiling Light",
  status: "ACTIVE",
  shopifyProductId: "111",
  tag: "REMOVE" as const,
  reason: "$58.05 spend = 116% of $49.99, 0 sales",
};

function deps(overrides: Partial<ArchiveDeps> = {}) {
  const shopify = new MockShopifyClient();
  const setStatus = vi.fn(async () => undefined);
  const addChange = vi.fn(async () => undefined);
  const scopes = vi.fn(async () => ["read_products", "write_products"]);
  const load = vi.fn(async () => product);
  const d: ArchiveDeps = { load, scopes, shopify, setStatus, addChange, now: new Date("2026-12-04T06:50:00Z"), ...overrides };
  return d as ArchiveDeps & { shopify: MockShopifyClient; setStatus: ReturnType<typeof vi.fn>; addChange: ReturnType<typeof vi.fn>; scopes: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn> };
}

describe("archive helpers", () => {
  it("allows only REMOVE and ZOMBIE", () => {
    expect(canArchiveTag("REMOVE")).toBe(true);
    expect(canArchiveTag("ZOMBIE")).toBe(true);
    expect(canArchiveTag("IMPROVE")).toBe(false);
    expect(canArchiveTag(null)).toBe(false);
  });
  it("names the product, tag and reason in the confirm copy", () => {
    const copy = archiveConfirmCopy({
      title: "Nalu Handwoven Bamboo Flush Mount Ceiling Light",
      tag: "REMOVE",
      reason: "$58.05 spend = 116% of $49.99, 0 sales",
    });
    expect(copy.heading).toBe("Archive Nalu Handwoven Bamboo Flush Mount Ceiling Light?");
    expect(copy.body).toContain("REMOVE: $58.05 spend = 116% of $49.99, 0 sales");
    expect(copy.body).toContain("This sets it to Archived in Shopify and removes it from the feed.");
  });
});

describe("archiveTaggedProduct", () => {
  it("archives a REMOVE product, updates status, and writes the log", async () => {
    const d = deps();
    const result = await archiveTaggedProduct(d, "p1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.shopifyWriteId).toBe("mock-archive-111");
    expect(d.shopify.calls).toEqual([{ method: "archiveProduct", args: ["111"] }]);
    expect(d.setStatus).toHaveBeenCalledWith("p1", "ARCHIVED");
    expect(d.addChange).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId: "s1",
        source: "ads_archive",
        title: "Archived Nalu Handwoven Bamboo Flush Mount Ceiling Light",
        description: expect.stringContaining("Tag REMOVE"),
      }),
    );
  });
  it("archives a ZOMBIE product", async () => {
    const d = deps({ load: vi.fn(async () => ({ ...product, tag: "ZOMBIE" as const, reason: "Advertised 60 days, $4.00 spend (under $10.00), 0 sales" })) });
    const result = await archiveTaggedProduct(d, "p1");
    expect(result.ok).toBe(true);
    expect(d.shopify.calls).toHaveLength(1);
  });
  it("refuses IMPROVE, untagged, missing, and already archived products without calling Shopify", async () => {
    for (const load of [
      vi.fn(async () => ({ ...product, tag: "IMPROVE" as const, reason: "25%" })),
      vi.fn(async () => ({ ...product, tag: null, reason: null })),
    ]) {
      const d = deps({ load });
      const result = await archiveTaggedProduct(d, "p1");
      expect(result).toEqual({
        ok: false,
        status: 409,
        error: "Only products tagged REMOVE or ZOMBIE can be archived from the Ads page.",
      });
      expect(d.shopify.calls).toEqual([]);
    }
    const missing = deps({ load: vi.fn(async () => null) });
    expect(await archiveTaggedProduct(missing, "nope")).toEqual({ ok: false, status: 404, error: "Product not found" });
    expect(missing.shopify.calls).toEqual([]);
    const archived = deps({ load: vi.fn(async () => ({ ...product, status: "ARCHIVED" })) });
    const already = await archiveTaggedProduct(archived, "p1");
    expect(already.ok).toBe(false);
    if (!already.ok) expect(already.status).toBe(409);
    expect(archived.shopify.calls).toEqual([]);
  });
  it("stops when write_products is missing and does not call Shopify", async () => {
    const d = deps({ scopes: vi.fn(async () => ["read_products", "read_orders"]) });
    const result = await archiveTaggedProduct(d, "p1");
    expect(result).toEqual({ ok: false, status: 403, error: MISSING_WRITE_PRODUCTS });
    expect(d.shopify.calls).toEqual([]);
    expect(d.setStatus).not.toHaveBeenCalled();
    expect(d.addChange).not.toHaveBeenCalled();
  });
  it("dry-run checks tag and scope but does not call Shopify or write", async () => {
    const d = deps({ dryRun: true });
    const result = await archiveTaggedProduct(d, "p1");
    expect(result).toMatchObject({ ok: true, dryRun: true, title: product.title, tag: "REMOVE" });
    expect(d.shopify.calls).toEqual([]);
    expect(d.setStatus).not.toHaveBeenCalled();
    expect(d.addChange).not.toHaveBeenCalled();
  });
  it("returns the Shopify error and does not write the log when the write fails", async () => {
    const shopify = new MockShopifyClient();
    shopify.archiveProduct = async () => {
      throw new Error("userErrors: status is invalid");
    };
    const d = deps({ shopify });
    const result = await archiveTaggedProduct(d, "p1");
    expect(result).toEqual({ ok: false, status: 502, error: "userErrors: status is invalid" });
    expect(d.setStatus).not.toHaveBeenCalled();
    expect(d.addChange).not.toHaveBeenCalled();
  });
});
