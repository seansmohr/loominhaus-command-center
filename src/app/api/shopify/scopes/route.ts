import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/guard";
import { isDemoMode } from "@/lib/env";
import { getShopifyClient, listShopifyAccessScopes, shopifyConnection } from "@/lib/shopify";
import { SHOPIFY_REQUIRED_SCOPES, missingShopifyScopes } from "@/lib/shopify-auth";

export async function GET() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const connection = shopifyConnection();
  const shopify = getShopifyClient();
  const mocked = isDemoMode() || process.env.SHOPIFY_MOCK === "true" || ("mode" in shopify && shopify.mode === "mock");
  try {
    const granted = mocked ? [...SHOPIFY_REQUIRED_SCOPES] : await listShopifyAccessScopes();
    return NextResponse.json({
      shop: connection.shopDomain,
      mode: connection.mode,
      mocked,
      granted,
      missing: missingShopifyScopes(granted.join(",")),
      hasWriteProducts: granted.includes("write_products"),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read Shopify scopes";
    return NextResponse.json({ error: message, shop: connection.shopDomain, mode: connection.mode }, { status: 502 });
  }
}
