export function env(name: string): string | undefined {
  const value = process.env[name];
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
}

export function isDemoMode(): boolean {
  const value = env("DEMO_MODE")?.toLowerCase();
  return value === "true" || value === "1" || value === "yes";
}

export function shopifyConfigFromEnv() {
  return {
    shopDomain: env("SHOPIFY_SHOP_DOMAIN"),
    clientId: env("SHOPIFY_CLIENT_ID"),
    clientSecret: env("SHOPIFY_CLIENT_SECRET"),
    adminToken: env("SHOPIFY_ADMIN_TOKEN"),
    apiVersion: env("SHOPIFY_API_VERSION") || "2026-10",
    webhookSecret: env("SHOPIFY_WEBHOOK_SECRET"),
  };
}

export function googleAdsConfigFromEnv() {
  return {
    serviceAccountJson: env("GOOGLE_ADS_SERVICE_ACCOUNT_JSON"),
    clientId: env("GOOGLE_ADS_CLIENT_ID"),
    clientSecret: env("GOOGLE_ADS_CLIENT_SECRET"),
    refreshToken: env("GOOGLE_ADS_REFRESH_TOKEN"),
    customerId: env("GOOGLE_ADS_CUSTOMER_ID"),
    loginCustomerId: env("GOOGLE_ADS_LOGIN_CUSTOMER_ID"),
    apiVersion: env("GOOGLE_ADS_API_VERSION"),
  };
}
