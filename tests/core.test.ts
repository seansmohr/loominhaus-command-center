import { createVerify, generateKeyPairSync } from "crypto";
import { describe, expect, it, vi } from "vitest";
import { decideProposal, type ApprovalRepository, type StoredProposal } from "@/lib/approvals";
import { MockShopifyClient } from "@/lib/shopify";
import { IntegrationError } from "@/lib/errors";
import {
  cogsPercent,
  cpc,
  ctr,
  isZombie,
  paymentFees,
  productCheckFlags,
  profitFigures,
  roas,
  roasDirection,
  suggestPrice,
} from "@/lib/calculations";
import { classifyShipment } from "@/lib/tracking";
import { roasTone, usdShort } from "@/lib/format";
import { lineNetRevenue, netRevenueByProduct, orderNetRevenue } from "@/lib/net-revenue";
import { allocateLandedCost, buildFulfilzOrderCogs, groupLandedByShopifyOrder, isCogsFlagged, landedCostOf, linePaidAmount, normalizeOrderName, weightedUnitLanded } from "@/lib/fulfilz-import";
import { isOpenCsStatus, normalizeCsItemType, parseRundownDate } from "@/lib/cs-rundown";
import { buildOfferIndex, matchOfferToProduct, parseShopifyOfferId } from "@/lib/offer-id";
import { resolveDateRange } from "@/lib/date-range";
import { toCsv } from "@/lib/csv";
import { suggestTitle, titleIssues } from "@/lib/titles";
import { canAccess } from "@/lib/permissions";
import { answerFromData } from "@/lib/analyst";
import {
  aggregateByOffer,
  clampSyncMinutes,
  formatGoogleAdsHttpError,
  googleAdsAuthMode,
  googleAdsHeaders,
  googleAdsSearch,
  isGoogleAdsCustomerId,
  parseServiceAccountJson,
  quotaAllows,
  signServiceAccountJwt,
  campaignDailyGaql,
  shoppingPerformanceGaql,
  storeToday,
  toShoppingRows,
} from "@/lib/google-ads-core";
import { getShopifyAccessToken, shopifyAuthMode, shopifyTokenEndpoint } from "@/lib/shopify-auth";
import { memoryTokenCache } from "@/lib/token-cache";
import { authorizeBearer, postToBot, recordBotReply, signPayload, verifySignature } from "@/lib/bots";

const thresholds = {
  minSpendWithoutSales: 40,
  roasDropPercent: 15,
  maxCpc: 1.25,
  minClicks: 20,
  minSpend: 25,
  improveRoasBelow: 2,
};

describe("store math", () => {
  it("computes ROAS, CPC, CTR, and direction", () => {
    expect(roas(2880, 640)).toBeCloseTo(4.5);
    expect(roas(10, 0)).toBeNull();
    expect(cpc(210, 70)).toBeCloseTo(3);
    expect(ctr(50, 1000)).toBeCloseTo(0.05);
    expect(roasDirection(4.5, 3)).toBe("up");
    expect(roasDirection(1.2, 3.2)).toBe("down");
    expect(roasDirection(2.02, 2)).toBe("flat");
    expect(roasDirection(null, 2)).toBe("unknown");
  });

  it("flags COGS, suggests a price at or under the target, and builds profit", () => {
    expect(cogsPercent(96, 234.99)).toBeGreaterThan(35);
    const price = suggestPrice(50, 35);
    expect(price).toBe(142.99);
    expect(cogsPercent(50, price as number)).toBeLessThanOrEqual(35);
    expect(suggestPrice(100, 35)).toBe(285.99);
    const fees = paymentFees(100, 2, 0.029, 0.3);
    expect(fees).toBeCloseTo(3.5);
    expect(profitFigures({ revenue: 100, cogs: 30, adSpend: 20, fees, refunds: 5 }).profit).toBeCloseTo(41.5);
  });

  it("applies zombie and product-check rules", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    expect(
      isZombie({
        status: "ACTIVE",
        publishedAt: new Date("2026-10-01T12:00:00Z"),
        spend30: 0,
        impressions30: 0,
        now,
        minLiveDays: 21,
        maxSpend: 0,
        maxImpressions: 0,
      }),
    ).toBe(true);
    expect(
      isZombie({
        status: "DRAFT",
        publishedAt: new Date("2026-10-01T12:00:00Z"),
        spend30: 0,
        impressions30: 0,
        now,
        minLiveDays: 21,
        maxSpend: 0,
        maxImpressions: 0,
      }),
    ).toBe(false);
    expect(
      productCheckFlags(
        { spend30: 92, conversionValue30: 0, clicks30: 80, roas7: null, roas30: null, cpc30: 1.1 },
        thresholds,
      ),
    ).toEqual(["spend_without_sales"]);
    expect(
      productCheckFlags(
        { spend30: 240, conversionValue30: 768, clicks30: 200, roas7: 1.2, roas30: 3.2, cpc30: 1.2 },
        thresholds,
      ),
    ).toContain("dropping_roas");
    expect(
      productCheckFlags(
        { spend30: 210, conversionValue30: 420, clicks30: 70, roas7: 2, roas30: 2, cpc30: 3 },
        thresholds,
      ),
    ).toContain("high_cpc");
    expect(
      productCheckFlags(
        { spend30: 110, conversionValue30: 132, clicks30: 150, roas7: 1.2, roas30: 1.2, cpc30: 0.73 },
        thresholds,
      ),
    ).toContain("improve");
  });

  it("classifies the supply chain and offer ids", () => {
    const settings = { stuckDays: 5, expiredDays: 12, failedAttempts: 1 };
    expect(
      classifyShipment(
        { shipmentStatus: "in_transit", hasTracking: true, daysSinceUpdate: 8, deliveryAttempts: 0, awaitingPickup: false, fulfilled: true },
        settings,
      ),
    ).toBe("stuck");
    expect(
      classifyShipment(
        { shipmentStatus: "in_transit", hasTracking: true, daysSinceUpdate: 16, deliveryAttempts: 0, awaitingPickup: false, fulfilled: true },
        settings,
      ),
    ).toBe("expired");
    expect(
      classifyShipment(
        { shipmentStatus: "attempted_delivery", hasTracking: true, daysSinceUpdate: 1, deliveryAttempts: 2, awaitingPickup: false, fulfilled: true },
        settings,
      ),
    ).toBe("failed_attempt");
    expect(
      classifyShipment(
        { shipmentStatus: "exception", hasTracking: true, daysSinceUpdate: 1, deliveryAttempts: 0, awaitingPickup: false, fulfilled: true },
        settings,
      ),
    ).toBe("exception");
    expect(
      classifyShipment(
        { shipmentStatus: null, hasTracking: false, daysSinceUpdate: null, deliveryAttempts: 0, awaitingPickup: true, fulfilled: false },
        settings,
      ),
    ).toBe("pickup");
    expect(
      classifyShipment(
        { shipmentStatus: null, hasTracking: false, daysSinceUpdate: null, deliveryAttempts: 0, awaitingPickup: false, fulfilled: true },
        settings,
      ),
    ).toBe("missing_tracking");
    expect(parseShopifyOfferId("shopify_US_1001_10011")).toEqual({
      country: "US",
      productId: "1001",
      variantId: "10011",
    });
    expect(parseShopifyOfferId("shopify_us_1001_10011")).toEqual({
      country: "US",
      productId: "1001",
      variantId: "10011",
    });
    expect(parseShopifyOfferId("not-an-offer")).toBeNull();
    const products = [
      { id: "dani", shopifyProductId: "111", title: "Dani", variants: [{ sku: "skuwall0820", shopifyVariantId: "222" }] },
      { id: "nalu", shopifyProductId: "333", title: "Nalu", variants: [{ sku: "Nalu4WK9P1", shopifyVariantId: "444" }] },
    ];
    const index = buildOfferIndex(products);
    expect(matchOfferToProduct("skuwall0820", index)?.id).toBe("dani");
    expect(matchOfferToProduct("SKUWALL0820", index)?.id).toBe("dani");
    expect(matchOfferToProduct("nalu4wk9p1", index)?.id).toBe("nalu");
    expect(matchOfferToProduct("shopify_US_111_222", index)?.id).toBe("dani");
    expect(matchOfferToProduct("444", index)?.id).toBe("nalu");
    expect(matchOfferToProduct("unknown-sku", index)).toBeNull();
  });
});

describe("titles and permissions", () => {
  it("rejects stuffing and builds one relevant addition", () => {
    expect(titleIssues("BEST pendant pendant pendant light SALE")).toEqual(
      expect.arrayContaining([expect.stringMatching(/promotional/i), expect.stringMatching(/Repeats/)]),
    );
    expect(titleIssues("A".repeat(151))).toContain("Longer than 150 characters");
    const suggestion = suggestTitle({
      currentTitle: "Lucienne Glass Pendant for Kitchen Islands with LED",
      productType: "Pendant",
      keywords: [
        { keyword: "kitchen island pendant", avgMonthlySearches: 8100 },
        { keyword: "black pendant light black pendant", avgMonthlySearches: 100 },
      ],
    });
    expect(suggestion.title.length).toBeLessThanOrEqual(150);
    expect(titleIssues(suggestion.title)).toEqual([]);
    expect(suggestion.reasoning.join(" ")).toMatch(/8,100/);
    const ariane = suggestTitle({
      currentTitle: "Ariane Nordic Pendant for Kitchens with Slim Rod",
      productType: "Pendant",
      tags: ["pendant", "kitchen"],
      keywords: [
        { keyword: "black pendant light", avgMonthlySearches: 9000 },
        { keyword: "kitchen island pendant", avgMonthlySearches: 8100 },
      ],
    });
    expect(ariane.title.toLowerCase()).not.toContain("black");
    expect(ariane.reasoning.join(" ")).toMatch(/would claim black/);
    expect(canAccess("owner", [], "cogs")).toBe(true);
    expect(canAccess("member", [{ tabKey: "ads", allowed: true }], "ads")).toBe(true);
    expect(canAccess("member", [{ tabKey: "ads", allowed: true }], "cogs")).toBe(false);
  });
});

describe("shopify client credentials", () => {
  it("uses the admin token override and never calls Shopify", async () => {
    const fetchImpl = vi.fn();
    const token = await getShopifyAccessToken({
      config: { adminToken: "static-token", clientId: "id", clientSecret: "secret", shopDomain: "ds2rih-0h.myshopify.com" },
      cache: memoryTokenCache(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(token.source).toBe("admin_token");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(shopifyAuthMode({ clientId: "a", clientSecret: "b", shopDomain: "ds2rih-0h" })).toBe("client_credentials");
  });

  it("requests a client-credentials token, caches it, and refreshes before expiry", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ access_token: "shpat_new", expires_in: 86399, scope: "read_products,write_products" }), { status: 200 }),
    );
    const cache = memoryTokenCache();
    const first = await getShopifyAccessToken({
      config: { clientId: "cid", clientSecret: "csecret", shopDomain: "https://ds2rih-0h.myshopify.com/admin" },
      cache,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: 1_000,
    });
    expect(shopifyTokenEndpoint("ds2rih-0h")).toBe("https://ds2rih-0h.myshopify.com/admin/oauth/access_token");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ds2rih-0h.myshopify.com/admin/oauth/access_token");
    expect(String(init.body)).toContain("grant_type=client_credentials");
    expect(String(init.body)).not.toContain("scope=");
    expect(first.accessToken).toBe("shpat_new");
    await getShopifyAccessToken({
      config: { clientId: "cid", clientSecret: "csecret", shopDomain: "ds2rih-0h.myshopify.com" },
      cache,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: 2_000,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await getShopifyAccessToken({
      config: { clientId: "cid", clientSecret: "csecret", shopDomain: "ds2rih-0h.myshopify.com" },
      cache,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: first.expiresAt! - 60_000,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("google ads auth and batching", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const json = JSON.stringify({
    type: "service_account",
    client_email: "ads@loominhaus.iam.gserviceaccount.com",
    private_key: pem,
    project_id: "loominhaus",
  });

  it("prefers the service account, ignores a developer token, and signs a JWT without sub", async () => {
    expect(googleAdsAuthMode({ serviceAccountJson: json, clientId: "c", clientSecret: "s", refreshToken: "r", customerId: "123-456-7890" })).toBe("service_account");
    expect(parseServiceAccountJson(Buffer.from(json).toString("base64")).client_email).toContain("gserviceaccount.com");
    const jwt = signServiceAccountJwt(parseServiceAccountJson(json), 1_700_000_000);
    const [header, payload, signature] = jwt.split(".");
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${header}.${payload}`);
    expect(verifier.verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    expect(claims.scope).toBe("https://www.googleapis.com/auth/adwords");
    expect(claims.sub).toBeUndefined();
    const headers = googleAdsHeaders({ accessToken: "ya29.token", loginCustomerId: "123-456-7890" });
    expect(headers.Authorization).toBe("Bearer ya29.token");
    expect(headers["login-customer-id"]).toBe("1234567890");
    expect(headers).not.toHaveProperty("developer-token");
    expect(clampSyncMinutes(15)).toBe(30);
    expect(clampSyncMinutes(90)).toBe(60);
    expect(quotaAllows(2879, 2)).toBe(false);
    const query = shoppingPerformanceGaql("2026-12-02");
    expect(query).toContain("segments.date >= '2026-09-04'");
    expect(shoppingPerformanceGaql("2026-12-02", 30)).toContain("segments.date >= '2026-11-03'");
    expect(query).toContain("segments.date <= '2026-12-02'");
    expect(query).not.toContain("LAST_30_DAYS");
    expect(query).not.toContain("WHERE segments.product_item_id =");
    expect(campaignDailyGaql("2026-12-02")).toContain("segments.date <= '2026-12-02'");
    expect(storeToday("America/Los_Angeles", new Date("2026-12-03T02:31:00.000Z"))).toBe("2026-12-02");
  });

  it("sends one searchStream and rolls daily rows into 7, 14, and 30 day windows", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            results: [
              { segments: { date: "2026-12-02", productItemId: "shopify_US_1001_10011" }, metrics: { impressions: "10", clicks: "2", costMicros: "2000000", conversionsValue: 8 } },
              { segments: { date: "2026-11-20", productItemId: "shopify_US_1001_10011" }, metrics: { impressions: "5", clicks: "1", costMicros: "1000000", conversionsValue: 3 } },
              { segments: { date: "2026-10-01", productItemId: "shopify_US_1001_10011" }, metrics: { impressions: "9", clicks: "1", costMicros: "1000000", conversionsValue: 1 } },
            ],
          },
        ]),
        { status: 200 },
      ),
    );
    const result = await googleAdsSearch({
      customerId: "123-456-7890",
      accessToken: "token",
      query: shoppingPerformanceGaql("2026-12-02"),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.headers).not.toHaveProperty("developer-token");
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toContain("/customers/1234567890/googleAds:searchStream");
    const aggregated = aggregateByOffer(toShoppingRows(result.rows), "2026-12-02");
    const row = aggregated.get("shopify_US_1001_10011");
    expect(row?.d7.clicks).toBe(2);
    expect(row?.d30.clicks).toBe(3);
    expect(row?.d30.impressions).toBe(15);
    expect(result.operations).toBe(1);
  });

  it("accepts a 10-digit customer id with or without dashes", () => {
    expect(isGoogleAdsCustomerId("123-456-7890")).toBe(true);
    expect(isGoogleAdsCustomerId("1234567890")).toBe(true);
    expect(isGoogleAdsCustomerId("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe(false);
    expect(isGoogleAdsCustomerId("")).toBe(false);
  });

  it("surfaces SearchStream error payloads that are JSON arrays", async () => {
    const body = [
      {
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          message: "Request contains an invalid argument.",
        },
      },
    ];
    expect(formatGoogleAdsHttpError(400, body)).toContain("INVALID_ARGUMENT");
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
    );
    await expect(
      googleAdsSearch({
        customerId: "1234567890",
        accessToken: "token",
        query: shoppingPerformanceGaql("2026-12-02"),
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/INVALID_ARGUMENT/);
  });
});

describe("approvals and bots", () => {
  function memoryRepo(proposal: StoredProposal) {
    const state: ApprovalRepository & {
      proposal: StoredProposal;
      changes: unknown[];
      price?: number;
      title?: string;
      archived: boolean;
    } = {
      proposal: { ...proposal },
      changes: [],
      archived: false,
      async getProposal() {
        return state.proposal;
      },
      async markProposal(_id, patch) {
        state.proposal = { ...state.proposal, status: patch.status };
      },
      async setVariantPrice(_id, price) {
        state.price = price;
      },
      async setProductTitle(_id, title) {
        state.title = title;
      },
      async archiveProduct() {
        state.archived = true;
      },
      async addChange(entry) {
        state.changes.push(entry);
      },
    };
    return state;
  }

  const base: StoredProposal = {
    id: "p1",
    storeId: "s1",
    type: "price",
    status: "pending",
    productId: "prod",
    variantId: "var",
    shopifyProductId: "1003",
    shopifyVariantId: "10031",
    productTitle: "Helene",
    currentValue: "234.99",
    proposedValue: "274.99",
    reasoning: "COGS is over 35%.",
  };

  it("writes price, title, and archive only after approval", async () => {
    const shopify = new MockShopifyClient();
    const repo = memoryRepo(base);
    const approved = await decideProposal(repo, shopify, { id: "p1", action: "approve", actor: "owner" });
    expect(approved.ok).toBe(true);
    expect(shopify.calls[0]).toMatchObject({ method: "updateVariantPrice", args: ["1003", "10031", "274.99"] });
    expect(repo.price).toBe(274.99);
    expect(repo.changes).toHaveLength(1);

    const rejectedRepo = memoryRepo({ ...base, id: "p2", type: "title", proposedValue: "New title" });
    const rejectShopify = new MockShopifyClient();
    await decideProposal(rejectedRepo, rejectShopify, { id: "p2", action: "reject", actor: "owner" });
    expect(rejectShopify.calls).toHaveLength(0);

    const failing = new MockShopifyClient();
    failing.archiveProduct = async () => {
      throw new IntegrationError("Shopify is not connected", "not_connected");
    };
    const zombieRepo = memoryRepo({ ...base, type: "zombie", proposedValue: "ARCHIVED" });
    const failed = await decideProposal(zombieRepo, failing, { id: "p1", action: "approve", actor: "owner" });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.status).toBe(409);
    expect(zombieRepo.archived).toBe(false);
  });

  it("signs outbound webhooks and accepts a bearer reply", async () => {
    const payload = {
      conversation_id: "c1",
      message: "Check yesterday's ROAS",
      from: "dashboard" as const,
      reply_url: "https://desk.example/api/bots/ads/reply",
    };
    const body = JSON.stringify(payload);
    const signature = signPayload(body, "secret");
    expect(verifySignature(body, signature, "secret")).toBe(true);
    expect(verifySignature(body, signature, "other")).toBe(false);
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 202 }));
    await postToBot({ webhookUrl: "https://bot.example/hook", secret: "secret", payload, fetchImpl: fetchImpl as unknown as typeof fetch });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)["X-Loominhaus-Signature"]).toBe(signPayload(String(init.body), "secret"));
    expect(authorizeBearer("Bearer secret", "secret")).toBe(true);
    expect(authorizeBearer("Bearer nope", "secret")).toBe(false);
    const messages: { id: string; conversationId: string; role: "bot"; body: string; status: string }[] = [];
    const saved = await recordBotReply(
      {
        async conversationExists() {
          return true;
        },
        async addMessage(message) {
          const row = { id: "m1", ...message } as (typeof messages)[number];
          messages.push(row);
          return row;
        },
      },
      { conversationId: "c1", message: "ROAS is 3.2" },
    );
    expect(saved.ok).toBe(true);
    expect(messages[0].body).toBe("ROAS is 3.2");
  });

  it("answers the analyst from supplied figures only", () => {
    const text = answerFromData("how is roas", {
      storeName: "LoominHaus",
      demo: true,
      revenue7: 1000,
      adSpend7: 250,
      roas7: 4,
      roas30: 3,
      profit7: 400,
      refunds7: 40,
      zombies: ["Colette"],
      highCogs: [],
      spendWithoutSales: [],
      dropping: ["Elise"],
      highCpc: [],
      stuck: 1,
      pendingTitles: 2,
      pendingPrices: 1,
    });
    expect(text).toContain("4.00");
    expect(text).toContain("Elise");
    expect(text).toContain("demo snapshots");
  });
});

describe("csv", () => {
  it("escapes quotes and commas", () => {
    expect(toCsv([{ name: 'He said "hi"', city: "A, B" }])).toBe('name,city\n"He said ""hi""","A, B"');
  });
});

describe("overview date ranges", () => {
  const today = "2026-12-02";

  it("defaults to the last 7 days, including today", () => {
    expect(resolveDateRange({}, today)).toEqual({
      preset: "7d",
      start: "2026-11-26",
      end: "2026-12-02",
      label: "Last 7 days",
    });
    expect(resolveDateRange({ range: "bogus" }, today).preset).toBe("7d");
  });

  it("resolves presets and a custom inclusive range", () => {
    expect(resolveDateRange({ range: "today" }, today)).toMatchObject({ start: "2026-12-02", end: "2026-12-02" });
    expect(resolveDateRange({ range: "yesterday" }, today)).toMatchObject({ start: "2026-12-01", end: "2026-12-01" });
    expect(resolveDateRange({ range: "14d" }, today)).toMatchObject({ start: "2026-11-19", end: "2026-12-02" });
    expect(resolveDateRange({ range: "30d" }, today)).toMatchObject({ start: "2026-11-03", end: "2026-12-02" });
    expect(resolveDateRange({ range: "month" }, today)).toMatchObject({ start: "2026-12-01", end: "2026-12-02", label: "This month" });
    expect(resolveDateRange({ range: "custom", from: "2026-11-20", to: "2026-11-10" }, today)).toEqual({
      preset: "custom",
      start: "2026-11-10",
      end: "2026-11-20",
      label: "2026-11-10 – 2026-11-20",
    });
  });
});

describe("roas tone", () => {
  it("colors ROAS like Pythago: green above 3, yellow up to 3, red at zero, neutral with no spend", () => {
    expect(roasTone(null)).toBe("none");
    expect(roasTone(0)).toBe("bad");
    expect(roasTone(0.98)).toBe("warn");
    expect(roasTone(3)).toBe("warn");
    expect(roasTone(3.0)).toBe("warn");
    expect(roasTone(3.01)).toBe("good");
    expect(roasTone(20.55)).toBe("good");
  });
});

describe("net revenue after refunds", () => {
  it("treats a fully refunded line as zero net revenue", () => {
    expect(lineNetRevenue({ price: 31.99, quantity: 1, refunded: 31.99 })).toBe(0);
    expect(orderNetRevenue({ total: 31.99, refunded: 31.99 })).toBe(0);
    expect(usdShort(1031.98)).toBe("$1,032");
    expect(usdShort(14.97)).toBe("$14.97");
  });

  it("attributes Shopify net revenue into 7, 14, and 30 day windows", () => {
    const products = [{ id: "noelle", variants: [{ sku: "csd2609101691-a" }] }];
    const orders = [
      {
        createdAt: new Date("2026-11-28T18:00:00.000Z"),
        lines: [{ sku: "CSD2609101691-A", price: 31.99, quantity: 1, refunded: 31.99 }],
      },
      {
        createdAt: new Date("2026-12-01T18:00:00.000Z"),
        lines: [{ sku: "other", price: 10, quantity: 1, refunded: 0 }],
      },
    ];
    const nets = netRevenueByProduct(products, orders, "2026-12-02", "America/Los_Angeles");
    expect(nets.get("noelle")).toEqual({ d7: 0, d14: 0, d30: 0 });
  });

  it("counts a 100% discounted line as zero net even without a refund", () => {
    expect(lineNetRevenue({ price: 0, quantity: 1, refunded: 0 })).toBe(0);
    const products = [{ id: "nalu", variants: [{ sku: "nalu4wk9p1" }] }];
    const orders = [
      {
        createdAt: new Date("2026-11-16T21:05:46.000Z"),
        lines: [{ sku: "NALU4WK9P1", price: 0, quantity: 1, refunded: 0 }],
      },
    ];
    const nets = netRevenueByProduct(products, orders, "2026-12-02", "America/Los_Angeles");
    expect(nets.get("nalu")).toEqual({ d7: 0, d14: 0, d30: 0 });
  });
});

describe("Fulfilz landed cost allocation", () => {
  it("normalizes Shopify order names and sums product, shipping, and fees", () => {
    expect(normalizeOrderName("12241007")).toBe("#12241007");
    expect(normalizeOrderName("#12241007")).toBe("#12241007");
    expect(landedCostOf({ productCost: 10, shippingCost: 2, otherFees: 1 })).toBe(13);
  });

  it("allocates landed cost by the amount the customer actually paid and flags COGS over 35%", () => {
    const [first, second] = allocateLandedCost(40, [
      { sku: "A", price: 60, quantity: 1, refunded: 0 },
      { sku: "B", price: 20, quantity: 1, refunded: 0 },
    ]);
    expect(first.unitCogs).toBe(30);
    expect(second.unitCogs).toBe(10);
    expect(isCogsFlagged(40, 80, 35)).toBe(true);
    expect(isCogsFlagged(20, 80, 35)).toBe(false);
    expect(linePaidAmount({ price: 38.99, quantity: 1, refunded: 38.99 })).toBe(0);
  });

  it("sums Fulfilz splits for the same Shopify order before allocating unit cost", () => {
    const splits = [
      { fulfilzOrderId: "DS202612030031-1", shopifyOrderName: "12241008", productCost: 35.17, shippingCost: 61.44, otherFees: 0 },
      { fulfilzOrderId: "DS202612030031-2", shopifyOrderName: "#12241008", productCost: 35.17, shippingCost: 61.44, otherFees: 0 },
      { fulfilzOrderId: "DS202611291494-1", shopifyOrderName: "12241005", productCost: 35.17, shippingCost: 66.58, otherFees: 0 },
      { fulfilzOrderId: "DS202611291494-2", shopifyOrderName: "12241005", productCost: 35.17, shippingCost: 66.58, otherFees: 0 },
      { fulfilzOrderId: "DS202611290545", shopifyOrderName: "12241004", productCost: 9.9, shippingCost: 28.36, otherFees: 0 },
    ];
    const grouped = groupLandedByShopifyOrder(splits);
    expect(grouped.get("#12241008")?.landed).toBe(193.22);
    expect(grouped.get("#12241005")?.landed).toBe(203.5);
    expect(grouped.get("#12241004")?.landed).toBe(38.26);

    const [dani] = allocateLandedCost(193.22, [{ sku: "SKUWALL0820", price: 312.495, quantity: 2, refunded: 0 }]);
    expect(dani.unitCogs).toBe(96.61);
    expect(weightedUnitLanded([{ quantity: 2, unitCogs: 96.61 }, { quantity: 2, unitCogs: 101.75 }])).toBe(99.18);

    const rows = buildFulfilzOrderCogs(
      [
        { id: "a", name: "#12241008", total: 624.99, refunded: 0, lines: [{ title: "Dani", sku: "SKUWALL0820", price: 312.5, quantity: 2, refunded: 0 }] },
        { id: "b", name: "#12241005", total: 406.99, refunded: 0, lines: [{ title: "Dani", sku: "SKUWALL0820", price: 203.5, quantity: 2, refunded: 0 }] },
        { id: "c", name: "#12241004", total: 31.99, refunded: 0, lines: [{ title: "Vivienne", sku: "VIV", price: 31.99, quantity: 1, refunded: 0 }] },
      ],
      splits,
      35,
    );
    const byName = Object.fromEntries(rows.map((row) => [row.orderName, row]));
    expect(byName["#12241008"].paid).toBe(624.99);
    expect(byName["#12241008"].cogsPercent).toBeCloseTo(30.915, 2);
    expect(byName["#12241008"].flagged).toBe(false);
    expect(byName["#12241008"].unitLanded).toBe(96.61);
    expect(byName["#12241005"].paid).toBe(406.99);
    expect(byName["#12241005"].cogsPercent).toBeCloseTo(50.001, 2);
    expect(byName["#12241005"].flagged).toBe(true);
    expect(byName["#12241005"].suggestedPrice).toBe(290.99);
    expect(byName["#12241004"].paid).toBe(31.99);
    expect(byName["#12241004"].cogsPercent).toBeCloseTo(119.6, 1);
    expect(byName["#12241004"].flagged).toBe(true);
    expect(byName["#12241004"].suggestedPrice).toBe(109.99);
  });
});

describe("Customer Service rundown items", () => {
  it("parses types and treats unresolved statuses as open", () => {
    expect(normalizeCsItemType("refund-request")).toBe("refund_request");
    expect(normalizeCsItemType("nope")).toBeNull();
    expect(isOpenCsStatus("open")).toBe(true);
    expect(isOpenCsStatus("pending")).toBe(true);
    expect(isOpenCsStatus("resolved")).toBe(false);
    expect(parseRundownDate("2026-12-03")?.toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(parseRundownDate("Dec 3")).toBeNull();
  });
});

describe("average CPC", () => {
  it("is null when there are no clicks and spend / clicks otherwise", () => {
    expect(cpc(50.21, 0)).toBeNull();
    expect(cpc(50.21, 7)).toBeCloseTo(7.172857, 5);
  });
});
