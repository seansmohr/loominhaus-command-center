/** Google Merchant offer ids from Shopify: shopify_US_<productId>_<variantId>. */
export function parseShopifyOfferId(
  offerId: string,
): { country: string; productId: string; variantId: string } | null {
  const match = offerId.trim().match(/^shopify_([A-Za-z]{2})_(\d+)_(\d+)$/);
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
