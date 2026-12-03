/** Google Merchant offer ids from Shopify: shopify_US_<productId>_<variantId>. */
export function parseShopifyOfferId(
  offerId: string,
): { country: string; productId: string; variantId: string } | null {
  const match = offerId.trim().match(/^shopify_([A-Za-z]{2})_(\d+)_(\d+)$/i);
  if (!match) return null;
  return {
    country: match[1].toUpperCase(),
    productId: match[2],
    variantId: match[3],
  };
}

export function shopifyOfferId(
  country: string,
  productId: string,
  variantId: string,
): string {
  return `shopify_${country.toUpperCase()}_${productId}_${variantId}`;
}

export type OfferCatalogVariant = { sku: string; shopifyVariantId: string };
export type OfferCatalogProduct<T = unknown> = T & {
  shopifyProductId: string;
  variants: OfferCatalogVariant[];
};

export function buildOfferIndex<T extends OfferCatalogProduct>(products: T[]) {
  const bySku = new Map<string, T>();
  const byVariantId = new Map<string, T>();
  const byProductAndVariant = new Map<string, T>();
  const byProductId = new Map<string, T>();
  for (const product of products) {
    byProductId.set(product.shopifyProductId.trim().toLowerCase(), product);
    for (const variant of product.variants) {
      const sku = variant.sku?.trim();
      if (sku) bySku.set(sku.toLowerCase(), product);
      const variantId = variant.shopifyVariantId.trim().toLowerCase();
      if (variantId) {
        byVariantId.set(variantId, product);
        byProductAndVariant.set(`${product.shopifyProductId.trim().toLowerCase()}:${variantId}`, product);
      }
    }
  }
  return { bySku, byVariantId, byProductAndVariant, byProductId };
}

/** Match a Google product_item_id to a Shopify product: shopify_US_id_id, SKU, or variant/product id. */
export function matchOfferToProduct<T extends OfferCatalogProduct>(
  offerId: string,
  index: ReturnType<typeof buildOfferIndex<T>>,
): T | null {
  const raw = offerId.trim();
  if (!raw) return null;
  const parsed = parseShopifyOfferId(raw);
  if (parsed) {
    return (
      index.byProductAndVariant.get(`${parsed.productId}:${parsed.variantId}`.toLowerCase()) ??
      index.byProductId.get(parsed.productId.toLowerCase()) ??
      null
    );
  }
  const key = raw.toLowerCase();
  return index.bySku.get(key) ?? index.byVariantId.get(key) ?? index.byProductId.get(key) ?? null;
}
