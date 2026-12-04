import { createSign } from "crypto";
import { IntegrationError } from "@/lib/errors";
import { tokenStillValid, type TokenCache } from "@/lib/token-cache";

export const ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const EXPLORER_DAILY_OPERATION_LIMIT = 2880;
export const ADS_HISTORY_DAYS = 90;

export const MIN_SYNC_MINUTES = 30;
export const MAX_SYNC_MINUTES = 60;
export const DEFAULT_SYNC_MINUTES = 45;
export const GOOGLE_TOKEN_BUFFER_MS = 5 * 60 * 1000;
export const DEFAULT_ADS_API_VERSION = "v26";

/** Calendar date in the store timezone. UTC would shift "today" after 4pm PT. */
export function storeToday(timeZone = "America/Los_Angeles", now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function dateRangeClause(today: string, days: number): string {
  const start = windowStart(today, days);
  return `segments.date >= '${start}' AND segments.date <= '${today}'`;
}

/** One GAQL report for every product, broken out by day, including today. */
export function shoppingPerformanceGaql(today: string, days = ADS_HISTORY_DAYS): string {
  return `
SELECT
  segments.date,
  segments.product_item_id,
  segments.product_title,
  metrics.impressions,
  metrics.clicks,
  metrics.cost_micros,
  metrics.conversions_value
FROM shopping_performance_view
WHERE ${dateRangeClause(today, days)}
`.trim();
}

/** Account spend and conversion value by day, including today. */
export function campaignDailyGaql(today: string, days = ADS_HISTORY_DAYS): string {
  return `
SELECT
  segments.date,
  campaign.id,
  metrics.impressions,
  metrics.clicks,
  metrics.cost_micros,
  metrics.conversions_value
FROM campaign
WHERE ${dateRangeClause(today, days)}
`.trim();
}


/** WeTracked conversion actions by day at the account level. */
export function customerConversionGaql(today: string, days = ADS_HISTORY_DAYS): string {
  return `
SELECT
  segments.date,
  segments.conversion_action_name,
  metrics.all_conversions
FROM customer
WHERE ${dateRangeClause(today, days)}
`.trim();
}

/** Per-product conversion actions. shopping_performance_view may reject conversion_action_name; the sync falls back. */
export function shoppingConversionGaql(today: string, days = ADS_HISTORY_DAYS): string {
  return `
SELECT
  segments.date,
  segments.product_item_id,
  segments.conversion_action_name,
  metrics.all_conversions
FROM shopping_performance_view
WHERE ${dateRangeClause(today, days)}
`.trim();
}

export type FunnelKind = "atc" | "checkout" | "purchase" | "pageview";

/** Only WeTracked conversion actions, matched by name. */
export function classifyWeTrackedAction(name: string): FunnelKind | null {
  const n = name.toLowerCase();
  if (!n.includes("wetrack")) return null;
  if (n.includes("add to cart")) return "atc";
  if (n.includes("begin checkout") || n.includes("checkout")) return "checkout";
  if (n.includes("purchase")) return "purchase";
  if (n.includes("pageview") || n.includes("page view")) return "pageview";
  return null;
}

export type ConversionRow = {
  date: string;
  offerId: string | null;
  action: FunnelKind;
  allConversions: number;
};

export type FunnelCounts = { atc: number; checkouts: number; purchases: number; pageviews: number };

export function emptyFunnel(): FunnelCounts {
  return { atc: 0, checkouts: 0, purchases: 0, pageviews: 0 };
}

export function addFunnel(target: FunnelCounts, row: ConversionRow) {
  if (row.action === "atc") target.atc += row.allConversions;
  else if (row.action === "checkout") target.checkouts += row.allConversions;
  else if (row.action === "purchase") target.purchases += row.allConversions;
  else target.pageviews += row.allConversions;
}

export function eventRate(events: number, clicks: number): number | null {
  if (!(clicks > 0)) return null;
  return events / clicks;
}


export type ServiceAccountKey = {
  client_email: string;
  private_key: string;
  project_id?: string;
};

export type GoogleAdsAuthConfig = {
  serviceAccountJson?: string;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  customerId?: string;
  loginCustomerId?: string;
};

export type GoogleAdsAuthMode = "service_account" | "oauth_refresh" | "unconfigured";

export function clampSyncMinutes(value: number | undefined): number {
  if (value == null || !Number.isFinite(value)) return DEFAULT_SYNC_MINUTES;
  return Math.min(MAX_SYNC_MINUTES, Math.max(MIN_SYNC_MINUTES, Math.round(value)));
}

export function quotaAllows(
  usedToday: number,
  incoming: number,
  limit = EXPLORER_DAILY_OPERATION_LIMIT,
): boolean {
  return usedToday + incoming <= limit;
}

export function googleAdsAuthMode(config: GoogleAdsAuthConfig): GoogleAdsAuthMode {
  if (!config.customerId?.trim()) return "unconfigured";
  if (config.serviceAccountJson?.trim()) return "service_account";
  if (config.clientId && config.clientSecret && config.refreshToken) return "oauth_refresh";
  return "unconfigured";
}

export function parseServiceAccountJson(raw: string): ServiceAccountKey {
  const text = raw.trim();
  if (!text) {
    throw new IntegrationError("GOOGLE_ADS_SERVICE_ACCOUNT_JSON is empty", "not_connected");
  }
  const jsonText = text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8");
  let parsed: {
    type?: string;
    client_email?: string;
    private_key?: string;
    project_id?: string;
  };
  try {
    parsed = JSON.parse(jsonText) as typeof parsed;
  } catch {
    throw new IntegrationError(
      "GOOGLE_ADS_SERVICE_ACCOUNT_JSON is not valid JSON or base64 JSON",
      "not_connected",
    );
  }
  if (parsed.type && parsed.type !== "service_account") {
    throw new IntegrationError("Google key type must be service_account", "not_connected");
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new IntegrationError(
      "Service account JSON is missing client_email or private_key",
      "not_connected",
    );
  }
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key,
    project_id: parsed.project_id,
  };
}

export function base64Url(input: Buffer | string): string {
  const buffer = typeof input === "string" ? Buffer.from(input) : input;
  return buffer.toString("base64url");
}

/** JWT bearer for a service account. No `sub` claim: the account is a Google Ads user itself. */
export function signServiceAccountJwt(key: ServiceAccountKey, nowSec: number): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: key.client_email,
      scope: ADS_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const unsigned = `${header}.${claims}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${base64Url(signer.sign(key.private_key))}`;
}

export function normalizeCustomerId(id: string): string {
  return id.replace(/-/g, "").trim();
}

/** Google Ads customer IDs are 10 digits (dashes optional). */
export function isGoogleAdsCustomerId(id: string | undefined): boolean {
  return /^\d{10}$/.test(normalizeCustomerId(id ?? ""));
}

export function formatGoogleAdsHttpError(status: number, payload: unknown, rawText?: string): string {
  const batches = Array.isArray(payload) ? payload : payload ? [payload] : [];
  for (const item of batches) {
    if (item && typeof item === "object" && "error" in item) {
      return JSON.stringify((item as { error: unknown }).error).slice(0, 800);
    }
  }
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return JSON.stringify(payload).slice(0, 800);
  }
  if (rawText?.trim()) return rawText.trim().slice(0, 800);
  return `HTTP ${status}`;
}

export function normalizeAdsApiVersion(version: string | undefined): string {
  const value = (version || DEFAULT_ADS_API_VERSION).trim();
  return value.startsWith("v") ? value : `v${value}`;
}

/** Developer tokens are sunset and are not sent. login-customer-id is only set for a manager. */
export function googleAdsHeaders(options: {
  accessToken: string;
  loginCustomerId?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.accessToken}`,
    "Content-Type": "application/json",
  };
  if (options.loginCustomerId?.trim()) {
    headers["login-customer-id"] = normalizeCustomerId(options.loginCustomerId);
  }
  return headers;
}

type FetchLike = typeof fetch;

async function readTokenError(response: Response): Promise<string> {
  const json = (await response.json().catch(() => ({}))) as {
    error?: string;
    error_description?: string;
  };
  const detail = [json.error, json.error_description].filter(Boolean).join(": ");
  return detail ? `${response.status} ${detail}` : String(response.status);
}

export async function fetchServiceAccountAccessToken(options: {
  key: ServiceAccountKey;
  fetchImpl?: FetchLike;
  now?: number;
}): Promise<{ accessToken: string; expiresAt: number; scope: string }> {
  const now = options.now ?? Date.now();
  const assertion = signServiceAccountJwt(options.key, Math.floor(now / 1000));
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });
  const response = await (options.fetchImpl ?? fetch)(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    throw new IntegrationError(
      `Google service-account token exchange failed (${await readTokenError(response)})`,
      "upstream",
    );
  }
  const json = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!json.access_token) {
    throw new IntegrationError("Google token response did not include an access token", "upstream");
  }
  const expiresIn = Number(json.expires_in ?? 3600);
  return {
    accessToken: json.access_token,
    expiresAt: now + expiresIn * 1000,
    scope: json.scope ?? ADS_SCOPE,
  };
}

export async function fetchRefreshTokenAccessToken(options: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
  now?: number;
}): Promise<{ accessToken: string; expiresAt: number; scope: string }> {
  const now = options.now ?? Date.now();
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: options.clientId,
    client_secret: options.clientSecret,
    refresh_token: options.refreshToken,
  });
  const response = await (options.fetchImpl ?? fetch)(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    throw new IntegrationError(
      `Google OAuth refresh failed (${await readTokenError(response)})`,
      "upstream",
    );
  }
  const json = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!json.access_token) {
    throw new IntegrationError("Google refresh response did not include an access token", "upstream");
  }
  const expiresIn = Number(json.expires_in ?? 3600);
  return {
    accessToken: json.access_token,
    expiresAt: now + expiresIn * 1000,
    scope: json.scope ?? ADS_SCOPE,
  };
}

export async function getGoogleAdsAccessToken(options: {
  config: GoogleAdsAuthConfig;
  cache: TokenCache;
  fetchImpl?: FetchLike;
  now?: number;
  bufferMs?: number;
}): Promise<{
  accessToken: string;
  source: "service_account" | "oauth_refresh" | "cache";
  expiresAt: number;
  scope?: string;
  mode: Exclude<GoogleAdsAuthMode, "unconfigured">;
}> {
  const now = options.now ?? Date.now();
  const bufferMs = options.bufferMs ?? GOOGLE_TOKEN_BUFFER_MS;
  const mode = googleAdsAuthMode(options.config);
  if (mode === "unconfigured") {
    throw new IntegrationError(
      "Google Ads is not connected. Set GOOGLE_ADS_SERVICE_ACCOUNT_JSON and GOOGLE_ADS_CUSTOMER_ID, or the OAuth refresh-token fallback.",
      "not_connected",
    );
  }
  const cacheKey =
    mode === "service_account"
      ? `googleads:service_account:${parseServiceAccountJson(options.config.serviceAccountJson as string).client_email}`
      : `googleads:oauth:${options.config.clientId}`;
  const cached = await options.cache.read(cacheKey);
  if (cached?.expiresAt && tokenStillValid(cached, now, bufferMs)) {
    return {
      accessToken: cached.accessToken,
      source: "cache",
      expiresAt: cached.expiresAt,
      scope: cached.scope,
      mode,
    };
  }
  const fresh =
    mode === "service_account"
      ? await fetchServiceAccountAccessToken({
          key: parseServiceAccountJson(options.config.serviceAccountJson as string),
          fetchImpl: options.fetchImpl,
          now,
        })
      : await fetchRefreshTokenAccessToken({
          clientId: options.config.clientId as string,
          clientSecret: options.config.clientSecret as string,
          refreshToken: options.config.refreshToken as string,
          fetchImpl: options.fetchImpl,
          now,
        });
  await options.cache.write(cacheKey, {
    accessToken: fresh.accessToken,
    expiresAt: fresh.expiresAt,
    scope: fresh.scope,
  });
  return { ...fresh, source: mode, mode };
}

export function googleAdsSearchUrl(customerId: string, apiVersion?: string): string {
  const version = normalizeAdsApiVersion(apiVersion);
  return `https://googleads.googleapis.com/${version}/customers/${normalizeCustomerId(customerId)}/googleAds:searchStream`;
}

export async function googleAdsSearch(options: {
  customerId: string;
  loginCustomerId?: string;
  accessToken: string;
  query: string;
  apiVersion?: string;
  fetchImpl?: FetchLike;
}): Promise<{ rows: Record<string, unknown>[]; operations: number }> {
  const response = await (options.fetchImpl ?? fetch)(
    googleAdsSearchUrl(options.customerId, options.apiVersion),
    {
      method: "POST",
      headers: googleAdsHeaders({
        accessToken: options.accessToken,
        loginCustomerId: options.loginCustomerId,
      }),
      body: JSON.stringify({ query: options.query }),
    },
  );
  const rawText = await response.text();
  let payload: unknown = null;
  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new IntegrationError(
      `Google Ads query failed: ${formatGoogleAdsHttpError(response.status, payload, rawText)}`,
      "upstream",
    );
  }
  return { rows: parseGoogleAdsStream(payload), operations: 1 };
}

export function parseGoogleAdsStream(payload: unknown): Record<string, unknown>[] {
  const batches = Array.isArray(payload) ? payload : payload ? [payload] : [];
  const rows: Record<string, unknown>[] = [];
  for (const batch of batches) {
    if (!batch || typeof batch !== "object") continue;
    const results = (batch as { results?: unknown[] }).results;
    if (!Array.isArray(results)) continue;
    for (const row of results) {
      if (row && typeof row === "object") rows.push(row as Record<string, unknown>);
    }
  }
  return rows;
}

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export type ShoppingMetricRow = {
  date: string;
  offerId: string;
  title?: string;
  impressions: number;
  clicks: number;
  costMicros: number;
  conversionValue: number;
};

export function toShoppingRows(raw: Record<string, unknown>[]): ShoppingMetricRow[] {
  const rows: ShoppingMetricRow[] = [];
  for (const row of raw) {
    const segments = (row.segments ?? {}) as Record<string, unknown>;
    const metrics = (row.metrics ?? {}) as Record<string, unknown>;
    const offerId = String(segments.productItemId ?? "");
    const date = String(segments.date ?? "");
    if (!offerId || !date) continue;
    rows.push({
      date,
      offerId,
      title: segments.productTitle ? String(segments.productTitle) : undefined,
      impressions: asNumber(metrics.impressions),
      clicks: asNumber(metrics.clicks),
      costMicros: asNumber(metrics.costMicros),
      conversionValue: asNumber(metrics.conversionsValue),
    });
  }
  return rows;
}

export type DailyAds = {
  date: string;
  spend: number;
  conversionValue: number;
  clicks: number;
  impressions: number;
};

export function toCampaignDaily(raw: Record<string, unknown>[]): DailyAds[] {
  const byDate = new Map<string, DailyAds>();
  for (const row of raw) {
    const segments = (row.segments ?? {}) as Record<string, unknown>;
    const metrics = (row.metrics ?? {}) as Record<string, unknown>;
    const date = String(segments.date ?? "");
    if (!date) continue;
    const current = byDate.get(date) ?? {
      date,
      spend: 0,
      conversionValue: 0,
      clicks: 0,
      impressions: 0,
    };
    current.spend += asNumber(metrics.costMicros) / 1_000_000;
    current.conversionValue += asNumber(metrics.conversionsValue);
    current.clicks += asNumber(metrics.clicks);
    current.impressions += asNumber(metrics.impressions);
    byDate.set(date, current);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type WindowMetrics = {
  spend: number;
  conversionValue: number;
  clicks: number;
  impressions: number;
};

export function windowStart(today: string, days: number): string {
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - (days - 1));
  return date.toISOString().slice(0, 10);
}


export function toConversionRows(raw: Record<string, unknown>[]): ConversionRow[] {
  const rows: ConversionRow[] = [];
  for (const row of raw) {
    const segments = (row.segments ?? {}) as Record<string, unknown>;
    const metrics = (row.metrics ?? {}) as Record<string, unknown>;
    const date = String(segments.date ?? "");
    if (!date) continue;
    const action = classifyWeTrackedAction(String(segments.conversionActionName ?? ""));
    if (!action) continue;
    const offer = segments.productItemId == null || String(segments.productItemId) === "" ? null : String(segments.productItemId);
    rows.push({
      date,
      offerId: offer,
      action,
      allConversions: asNumber(metrics.allConversions),
    });
  }
  return rows;
}

export function aggregateFunnelByDate(rows: ConversionRow[]): Map<string, FunnelCounts> {
  const map = new Map<string, FunnelCounts>();
  for (const row of rows) {
    const current = map.get(row.date) ?? emptyFunnel();
    addFunnel(current, row);
    map.set(row.date, current);
  }
  return map;
}

export function aggregateFunnelByOffer(rows: ConversionRow[], today: string) {
  const start7 = windowStart(today, 7);
  const start14 = windowStart(today, 14);
  const start30 = windowStart(today, 30);
  const map = new Map<string, { d7: FunnelCounts; d14: FunnelCounts; d30: FunnelCounts; life: FunnelCounts }>();
  for (const row of rows) {
    if (!row.offerId || row.date > today) continue;
    const current = map.get(row.offerId) ?? { d7: emptyFunnel(), d14: emptyFunnel(), d30: emptyFunnel(), life: emptyFunnel() };
    addFunnel(current.life, row);
    if (row.date >= start30) addFunnel(current.d30, row);
    if (row.date >= start14) addFunnel(current.d14, row);
    if (row.date >= start7) addFunnel(current.d7, row);
    map.set(row.offerId, current);
  }
  return map;
}

export function sumFunnelInRange(byDate: Map<string, FunnelCounts>, start: string, end: string): FunnelCounts {
  const total = emptyFunnel();
  for (const [date, counts] of byDate) {
    if (date < start || date > end) continue;
    total.atc += counts.atc;
    total.checkouts += counts.checkouts;
    total.purchases += counts.purchases;
    total.pageviews += counts.pageviews;
  }
  return total;
}


function emptyWindow(): WindowMetrics {
  return { spend: 0, conversionValue: 0, clicks: 0, impressions: 0 };
}

function addRow(target: WindowMetrics, row: ShoppingMetricRow) {
  target.spend += row.costMicros / 1_000_000;
  target.conversionValue += row.conversionValue;
  target.clicks += row.clicks;
  target.impressions += row.impressions;
}

export function aggregateByOffer(rows: ShoppingMetricRow[], today: string) {
  const start7 = windowStart(today, 7);
  const start14 = windowStart(today, 14);
  const start30 = windowStart(today, 30);
  const map = new Map<
    string,
    {
      d7: WindowMetrics;
      d14: WindowMetrics;
      d30: WindowMetrics;
      /** Everything in the pulled history (since launch for this account). */
      life: WindowMetrics;
      /** First date the offer had an impression or spend. */
      firstDate: string | null;
      title?: string;
    }
  >();
  for (const row of rows) {
    if (row.date > today) continue;
    const current = map.get(row.offerId) ?? {
      d7: emptyWindow(),
      d14: emptyWindow(),
      d30: emptyWindow(),
      life: emptyWindow(),
      firstDate: null,
      title: row.title,
    };
    if (row.title) current.title = row.title;
    addRow(current.life, row);
    if ((row.impressions > 0 || row.costMicros > 0) && (current.firstDate == null || row.date < current.firstDate)) {
      current.firstDate = row.date;
    }
    if (row.date >= start30) addRow(current.d30, row);
    if (row.date >= start14) addRow(current.d14, row);
    if (row.date >= start7) addRow(current.d7, row);
    map.set(row.offerId, current);
  }
  return map;
}

/** Whole days from `from` to `to` inclusive (YYYY-MM-DD). */
export function inclusiveDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00.000Z`);
  const b = Date.parse(`${to}T00:00:00.000Z`);
  return Math.floor((b - a) / 86_400_000) + 1;
}

export async function googleAdsKeywordIdeas(options: {
  customerId: string;
  loginCustomerId?: string;
  accessToken: string;
  keywords: string[];
  apiVersion?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ideas: { keyword: string; avgMonthlySearches: number; competition: string }[]; operations: number }> {
  const version = normalizeAdsApiVersion(options.apiVersion);
  const response = await (options.fetchImpl ?? fetch)(
    `https://googleads.googleapis.com/${version}/customers/${normalizeCustomerId(options.customerId)}:generateKeywordIdeas`,
    {
      method: "POST",
      headers: googleAdsHeaders({
        accessToken: options.accessToken,
        loginCustomerId: options.loginCustomerId,
      }),
      body: JSON.stringify({
        language: "languageConstants/1000",
        geoTargetConstants: ["geoTargetConstants/2840"],
        keywordSeed: { keywords: options.keywords },
      }),
    },
  );
  const payload = (await response.json().catch(() => ({}))) as {
    results?: {
      text?: string;
      keywordIdeaMetrics?: { avgMonthlySearches?: string | number; competition?: string };
    }[];
    error?: unknown;
  };
  if (!response.ok) {
    throw new IntegrationError(`Keyword Planner failed: ${JSON.stringify(payload.error ?? response.status).slice(0, 400)}`, "upstream");
  }
  return {
    operations: 1,
    ideas: (payload.results ?? []).map((idea) => ({
      keyword: idea.text ?? "",
      avgMonthlySearches: Number(idea.keywordIdeaMetrics?.avgMonthlySearches ?? 0),
      competition: idea.keywordIdeaMetrics?.competition ?? "UNSPECIFIED",
    })).filter((idea) => idea.keyword),
  };
}
