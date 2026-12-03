import { IntegrationError } from "@/lib/errors";
import { tokenStillValid, type TokenCache } from "@/lib/token-cache";

export const SHOPIFY_REQUIRED_SCOPES = [
  "read_products",
  "write_products",
  "read_orders",
  "read_all_orders",
  "read_fulfillments",
  "read_inventory",
  "read_customers",
] as const;

export const SHOPIFY_TOKEN_BUFFER_MS = 5 * 60 * 1000;

export type ShopifyAuthConfig = {
  shopDomain?: string;
  clientId?: string;
  clientSecret?: string;
  /** Optional static token. When set, client credentials are not called. */
  adminToken?: string;
};

export type ShopifyAuthMode = "admin_token" | "client_credentials" | "unconfigured";

export function shopifyAuthMode(config: ShopifyAuthConfig): ShopifyAuthMode {
  if (config.adminToken) return "admin_token";
  if (config.clientId && config.clientSecret && config.shopDomain) return "client_credentials";
  return "unconfigured";
}

export function normalizeShopDomain(input: string): string {
  let host = input.trim().toLowerCase();
  host = host.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!host) {
    throw new IntegrationError("SHOPIFY_SHOP_DOMAIN is empty", "not_connected");
  }
  if (!host.includes(".")) host = `${host}.myshopify.com`;
  return host;
}

export function shopifyTokenEndpoint(shopDomain: string): string {
  return `https://${normalizeShopDomain(shopDomain)}/admin/oauth/access_token`;
}

export function shopifyCacheKey(shopDomain: string): string {
  return `shopify:${normalizeShopDomain(shopDomain)}`;
}

export function missingShopifyScopes(granted: string | undefined): string[] {
  const have = new Set(
    (granted ?? "")
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean),
  );
  return SHOPIFY_REQUIRED_SCOPES.filter((scope) => !have.has(scope));
}

type FetchLike = typeof fetch;

export async function requestClientCredentialsToken(options: {
  shopDomain: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: FetchLike;
  now?: number;
}): Promise<{ accessToken: string; expiresAt: number; scope: string; expiresIn: number }> {
  const now = options.now ?? Date.now();
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: options.clientId,
    client_secret: options.clientSecret,
  });
  const response = await (options.fetchImpl ?? fetch)(shopifyTokenEndpoint(options.shopDomain), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!response.ok || !json.access_token) {
    const detail = [json.error, json.error_description].filter(Boolean).join(": ");
    throw new IntegrationError(
      detail
        ? `Shopify token request failed (${response.status}): ${detail}`
        : `Shopify token request failed (${response.status})`,
      "upstream",
    );
  }
  const expiresIn = Number(json.expires_in ?? 86_399);
  return {
    accessToken: json.access_token,
    expiresIn,
    expiresAt: now + expiresIn * 1000,
    scope: json.scope ?? "",
  };
}

export async function getShopifyAccessToken(options: {
  config: ShopifyAuthConfig;
  cache: TokenCache;
  fetchImpl?: FetchLike;
  now?: number;
  bufferMs?: number;
}): Promise<{
  accessToken: string;
  source: "admin_token" | "cache" | "client_credentials";
  expiresAt: number | null;
  scope?: string;
}> {
  const now = options.now ?? Date.now();
  const bufferMs = options.bufferMs ?? SHOPIFY_TOKEN_BUFFER_MS;
  const mode = shopifyAuthMode(options.config);
  if (mode === "unconfigured") {
    throw new IntegrationError(
      "Shopify is not connected. Set SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET, and SHOPIFY_SHOP_DOMAIN, or SHOPIFY_ADMIN_TOKEN.",
      "not_connected",
    );
  }
  if (mode === "admin_token") {
    return {
      accessToken: options.config.adminToken as string,
      source: "admin_token",
      expiresAt: null,
    };
  }
  const shop = normalizeShopDomain(options.config.shopDomain as string);
  const key = shopifyCacheKey(shop);
  const cached = await options.cache.read(key);
  if (cached && tokenStillValid(cached, now, bufferMs)) {
    return {
      accessToken: cached.accessToken,
      source: "cache",
      expiresAt: cached.expiresAt,
      scope: cached.scope,
    };
  }
  const fresh = await requestClientCredentialsToken({
    shopDomain: shop,
    clientId: options.config.clientId as string,
    clientSecret: options.config.clientSecret as string,
    fetchImpl: options.fetchImpl,
    now,
  });
  await options.cache.write(key, {
    accessToken: fresh.accessToken,
    expiresAt: fresh.expiresAt,
    scope: fresh.scope,
  });
  return {
    accessToken: fresh.accessToken,
    source: "client_credentials",
    expiresAt: fresh.expiresAt,
    scope: fresh.scope,
  };
}
