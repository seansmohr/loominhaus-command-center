import { IntegrationError } from "@/lib/errors";
import { shopifyConfigFromEnv } from "@/lib/env";
import { isDemoMode } from "@/lib/env";
import { prismaTokenCache } from "@/lib/db";
import {
  getShopifyAccessToken,
  normalizeShopDomain,
  shopifyAuthMode,
  type ShopifyAuthConfig,
} from "@/lib/shopify-auth";
import type { ShopifyWriteClient } from "@/lib/approvals";

export class MockShopifyClient implements ShopifyWriteClient {
  readonly mode = "mock" as const;
  readonly calls: { method: string; args: string[] }[] = [];

  async updateProductTitle(shopifyProductId: string, title: string) {
    this.calls.push({ method: "updateProductTitle", args: [shopifyProductId, title] });
    return { id: `mock-title-${shopifyProductId}` };
  }

  async updateVariantPrice(shopifyProductId: string, shopifyVariantId: string, price: string) {
    this.calls.push({
      method: "updateVariantPrice",
      args: [shopifyProductId, shopifyVariantId, price],
    });
    return { id: `mock-price-${shopifyVariantId}` };
  }

  async archiveProduct(shopifyProductId: string) {
    this.calls.push({ method: "archiveProduct", args: [shopifyProductId] });
    return { id: `mock-archive-${shopifyProductId}` };
  }
}

export class UnconfiguredShopifyClient implements ShopifyWriteClient {
  readonly mode = "unconfigured" as const;

  private fail(): never {
    throw new IntegrationError(
      "Shopify is not connected. Set SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET, and SHOPIFY_SHOP_DOMAIN.",
      "not_connected",
    );
  }

  updateProductTitle(): Promise<{ id: string }> {
    this.fail();
  }
  updateVariantPrice(): Promise<{ id: string }> {
    this.fail();
  }
  archiveProduct(): Promise<{ id: string }> {
    this.fail();
  }
}

function gid(type: "Product" | "ProductVariant", id: string): string {
  if (id.startsWith("gid://")) return id;
  return `gid://shopify/${type}/${id}`;
}

export class LiveShopifyClient implements ShopifyWriteClient {
  readonly mode = "live" as const;

  constructor(
    private readonly config: ShopifyAuthConfig & { apiVersion: string },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const token = await getShopifyAccessToken({
      config: this.config,
      cache: prismaTokenCache(),
      fetchImpl: this.fetchImpl,
    });
    const shop = normalizeShopDomain(this.config.shopDomain as string);
    const response = await this.fetchImpl(
      `https://${shop}/admin/api/${this.config.apiVersion}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token.accessToken,
        },
        body: JSON.stringify({ query, variables }),
      },
    );
    const json = (await response.json().catch(() => ({}))) as {
      data?: T;
      errors?: { message: string }[];
    };
    if (!response.ok || json.errors?.length) {
      throw new IntegrationError(
        json.errors?.map((error) => error.message).join("; ") ||
          `Shopify Admin API failed (${response.status})`,
        "upstream",
      );
    }
    return json.data as T;
  }

  async updateProductTitle(shopifyProductId: string, title: string) {
    const data = await this.graphql<{
      productUpdate: { product: { id: string } | null; userErrors: { message: string }[] };
    }>(
      `mutation Title($product: ProductUpdateInput!) {
        productUpdate(product: $product) {
          product { id title }
          userErrors { field message }
        }
      }`,
      { product: { id: gid("Product", shopifyProductId), title } },
    );
    const errors = data.productUpdate.userErrors;
    if (errors.length) throw new IntegrationError(errors.map((e) => e.message).join("; "), "upstream");
    return { id: data.productUpdate.product?.id ?? gid("Product", shopifyProductId) };
  }

  async updateVariantPrice(shopifyProductId: string, shopifyVariantId: string, price: string) {
    const data = await this.graphql<{
      productVariantsBulkUpdate: {
        productVariants: { id: string }[];
        userErrors: { message: string }[];
      };
    }>(
      `mutation Price($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) {
          productVariants { id }
          userErrors { field message }
        }
      }`,
      {
        productId: gid("Product", shopifyProductId),
        variants: [{ id: gid("ProductVariant", shopifyVariantId), price }],
      },
    );
    const errors = data.productVariantsBulkUpdate.userErrors;
    if (errors.length) throw new IntegrationError(errors.map((e) => e.message).join("; "), "upstream");
    return { id: data.productVariantsBulkUpdate.productVariants[0]?.id ?? shopifyVariantId };
  }

  async archiveProduct(shopifyProductId: string) {
    const data = await this.graphql<{
      productUpdate: { product: { id: string } | null; userErrors: { message: string }[] };
    }>(
      `mutation Archive($product: ProductUpdateInput!) {
        productUpdate(product: $product) {
          product { id status }
          userErrors { field message }
        }
      }`,
      { product: { id: gid("Product", shopifyProductId), status: "ARCHIVED" } },
    );
    const errors = data.productUpdate.userErrors;
    if (errors.length) throw new IntegrationError(errors.map((e) => e.message).join("; "), "upstream");
    return { id: data.productUpdate.product?.id ?? shopifyProductId };
  }
}


export async function listShopifyAccessScopes(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const config = shopifyConfigFromEnv();
  const token = await getShopifyAccessToken({ config, cache: prismaTokenCache(), fetchImpl });
  const shop = normalizeShopDomain(config.shopDomain as string);
  const response = await fetchImpl(`https://${shop}/admin/oauth/access_scopes.json`, {
    headers: { "X-Shopify-Access-Token": token.accessToken, Accept: "application/json" },
  });
  const json = (await response.json().catch(() => ({}))) as {
    access_scopes?: { handle?: string }[];
    errors?: { message: string }[];
  };
  if (!response.ok) {
    throw new IntegrationError(
      json.errors?.map((error) => error.message).join("; ") || `Shopify access scopes request failed (${response.status})`,
      "upstream",
    );
  }
  return (json.access_scopes ?? []).map((row) => row.handle ?? "").filter(Boolean);
}

export function getShopifyClient(): ShopifyWriteClient {
  if (isDemoMode() || process.env.SHOPIFY_MOCK === "true") return new MockShopifyClient();
  const config = shopifyConfigFromEnv();
  if (shopifyAuthMode(config) === "unconfigured") return new UnconfiguredShopifyClient();
  return new LiveShopifyClient({ ...config, apiVersion: config.apiVersion });
}

export function shopifyConnection() {
  const config = shopifyConfigFromEnv();
  const mode = shopifyAuthMode(config);
  return {
    connected: mode !== "unconfigured",
    mode,
    shopDomain: config.shopDomain ?? null,
    apiVersion: config.apiVersion,
    demoWritesMocked: isDemoMode(),
  };
}

/** Shared Admin GraphQL helper. Uses the existing app token. Never log the token. */
export async function shopifyAdminGraphql<T>(
  query: string,
  variables: Record<string, unknown> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const config = shopifyConfigFromEnv();
  if (shopifyAuthMode(config) === "unconfigured") {
    throw new IntegrationError(
      "Shopify is not connected. Set SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET, and SHOPIFY_SHOP_DOMAIN.",
      "not_connected",
    );
  }
  const token = await getShopifyAccessToken({
    config,
    cache: prismaTokenCache(),
    fetchImpl,
  });
  const shop = normalizeShopDomain(config.shopDomain as string);
  const response = await fetchImpl(`https://${shop}/admin/api/${config.apiVersion}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token.accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json().catch(() => ({}))) as {
    data?: T;
    errors?: { message: string }[];
  };
  if (!response.ok || json.errors?.length) {
    throw new IntegrationError(
      json.errors?.map((error) => error.message).join("; ") ||
        `Shopify Admin API failed (${response.status})`,
      "upstream",
    );
  }
  return json.data as T;
}
