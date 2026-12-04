import { prisma, prismaTokenCache } from "@/lib/db";
import { env, googleAdsConfigFromEnv, isDemoMode, shopifyConfigFromEnv } from "@/lib/env";
import { IntegrationError } from "@/lib/errors";
import {
  ADS_HISTORY_DAYS,
  EXPLORER_DAILY_OPERATION_LIMIT,
  MIN_SYNC_MINUTES,
  aggregateByOffer,
  aggregateFunnelByDate,
  aggregateFunnelByOffer,
  campaignDailyGaql,
  customerConversionGaql,
  emptyFunnel,
  eventRate,
  getGoogleAdsAccessToken,
  googleAdsAuthMode,
  isGoogleAdsCustomerId,
  googleAdsSearch,
  quotaAllows,
  shoppingConversionGaql,
  shoppingPerformanceGaql,
  storeToday,
  sumFunnelInRange,
  toCampaignDaily,
  toConversionRows,
  toShoppingRows,
  windowStart,
  inclusiveDays,
  type FunnelCounts,
  type WindowMetrics,
} from "@/lib/google-ads-core";
import { buildOfferIndex, matchOfferToProduct } from "@/lib/offer-id";
import { getShopifyAccessToken, normalizeShopDomain, shopifyAuthMode } from "@/lib/shopify-auth";
import { getSupplier } from "@/lib/supplier";
import { reapplyAllFulfilzCosts } from "@/lib/fulfilz-import";
import { round2 } from "@/lib/calculations";
import { runProductRules } from "@/lib/product-rules-run";

type SyncNote = { source: string; status: "success" | "skipped" | "error"; message: string };

function gidTail(id: string): string {
  const parts = id.split("/");
  return parts[parts.length - 1] || id;
}

/** One calendar day earlier so timezone edges are not dropped from the order query. */
function shiftIsoForQuery(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}


async function quotaToday(): Promise<{ date: string; operations: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const row = await prisma.setting.findUnique({ where: { key: "googleAdsQuota" } });
  const value = (row?.value ?? {}) as { date?: string; operations?: number };
  if (value.date !== today) return { date: today, operations: 0 };
  return { date: today, operations: Number(value.operations ?? 0) };
}

async function saveQuota(date: string, operations: number) {
  await prisma.setting.upsert({
    where: { key: "googleAdsQuota" },
    create: { key: "googleAdsQuota", value: { date, operations } },
    update: { value: { date, operations } },
  });
}

async function ensureStore() {
  const domain = shopifyConfigFromEnv().shopDomain
    ? normalizeShopDomain(shopifyConfigFromEnv().shopDomain as string)
    : "ds2rih-0h.myshopify.com";
  return prisma.store.upsert({
    where: { myshopifyDomain: domain },
    create: {
      slug: "loominhaus",
      name: "LoominHaus",
      domain: "loominhaus.com",
      myshopifyDomain: domain,
      currency: "USD",
      country: "US",
      timezone: "America/Los_Angeles",
    },
    update: {},
  });
}

async function shopifyGraphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const config = shopifyConfigFromEnv();
  const token = await getShopifyAccessToken({ config, cache: prismaTokenCache() });
  const shop = normalizeShopDomain(config.shopDomain as string);
  const response = await fetch(`https://${shop}/admin/api/${config.apiVersion}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token.accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as { data?: T; errors?: { message: string }[] };
  if (!response.ok || json.errors?.length) {
    throw new IntegrationError(
      json.errors?.map((error) => error.message).join("; ") || `Shopify sync failed (${response.status})`,
      "upstream",
    );
  }
  return json.data as T;
}

async function syncShopify(storeId: string): Promise<SyncNote> {
  const config = shopifyConfigFromEnv();
  if (shopifyAuthMode(config) === "unconfigured") {
    return {
      source: "shopify",
      status: "skipped",
      message: "Shopify is not connected. Add the Dev Dashboard client id and secret, or SHOPIFY_ADMIN_TOKEN.",
    };
  }
  let cursor: string | null = null;
  let productCount = 0;
  for (let page = 0; page < 8; page += 1) {
    const data: {
      products: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: {
          id: string;
          title: string;
          handle: string;
          status: string;
          productType: string;
          tags: string[];
          vendor: string;
          publishedAt: string | null;
          variants: {
            nodes: {
              id: string;
              sku: string | null;
              title: string;
              price: string;
              compareAtPrice: string | null;
              inventoryQuantity: number | null;
            }[];
          };
        }[];
      };
    } = await shopifyGraphql(
      `query Products($cursor: String) {
        products(first: 50, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id title handle status productType tags vendor publishedAt
            variants(first: 50) {
              nodes { id sku title price compareAtPrice inventoryQuantity }
            }
          }
        }
      }`,
      { cursor },
    );
    for (const node of data.products.nodes) {
      const shopifyProductId = gidTail(node.id);
      const product = await prisma.product.upsert({
        where: { storeId_shopifyProductId: { storeId, shopifyProductId } },
        create: {
          storeId,
          shopifyProductId,
          title: node.title,
          handle: node.handle,
          status: node.status,
          productType: node.productType || "Uncategorized",
          tags: node.tags,
          vendor: node.vendor || "LoominHaus",
          publishedAt: node.publishedAt ? new Date(node.publishedAt) : null,
        },
        update: {
          title: node.title,
          handle: node.handle,
          status: node.status,
          productType: node.productType || "Uncategorized",
          tags: node.tags,
          vendor: node.vendor || "LoominHaus",
          publishedAt: node.publishedAt ? new Date(node.publishedAt) : null,
        },
      });
      for (const variant of node.variants.nodes) {
        const shopifyVariantId = gidTail(variant.id);
        const existing = await prisma.variant.findUnique({
          where: { productId_shopifyVariantId: { productId: product.id, shopifyVariantId } },
        });
        const data = {
          sku: variant.sku || shopifyVariantId,
          title: variant.title,
          price: variant.price,
          compareAtPrice: variant.compareAtPrice,
          inventoryQty: variant.inventoryQuantity ?? 0,
        };
        if (existing) {
          await prisma.variant.update({ where: { id: existing.id }, data });
        } else {
          await prisma.variant.create({
            data: { productId: product.id, shopifyVariantId, ...data },
          });
        }
      }
      productCount += 1;
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }

  cursor = null;
  let orderCount = 0;
  for (let page = 0; page < 8; page += 1) {
    const data: {
      orders: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: {
          id: string;
          name: string;
          email: string | null;
          createdAt: string;
          displayFinancialStatus: string | null;
          test?: boolean;
          displayFulfillmentStatus: string;
          originalTotalPriceSet: { shopMoney: { amount: string } };
          currentTotalPriceSet: { shopMoney: { amount: string } };
          totalRefundedSet: { shopMoney: { amount: string } };
          shippingAddress: {
            name: string | null;
            address1: string | null;
            address2: string | null;
            city: string | null;
            provinceCode: string | null;
            zip: string | null;
            countryCodeV2: string | null;
          } | null;
          lineItems: {
            nodes: {
              id: string;
              sku: string | null;
              title: string;
              quantity: number;
              originalUnitPriceSet: { shopMoney: { amount: string } };
              discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: string } };
            }[];
          };
          refunds: {
            refundLineItems: {
              nodes: {
                quantity: number;
                lineItem: { id: string; sku: string | null };
                subtotalSet: { shopMoney: { amount: string } };
              }[];
            };
          }[];
          fulfillments: {
            status: string;
            displayStatus: string | null;
            createdAt: string;
            updatedAt: string;
            trackingInfo: { number: string | null; company: string | null }[];
          }[];
        }[];
      };
    } = await shopifyGraphql(
      `query Orders($cursor: String) {
        orders(first: 40, after: $cursor, sortKey: CREATED_AT, reverse: true) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id name email createdAt test displayFinancialStatus displayFulfillmentStatus
            originalTotalPriceSet { shopMoney { amount } }
            currentTotalPriceSet { shopMoney { amount } }
            totalRefundedSet { shopMoney { amount } }
            shippingAddress { name address1 address2 city provinceCode zip countryCodeV2 }
            lineItems(first: 50) { nodes { id sku title quantity originalUnitPriceSet { shopMoney { amount } } discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } } } }
            refunds(first: 20) { refundLineItems(first: 50) { nodes { quantity lineItem { id sku } subtotalSet { shopMoney { amount } } } } }
            fulfillments { status displayStatus createdAt updatedAt trackingInfo { number company } }
          }
        }
      }`,
      { cursor },
    );
    for (const node of data.orders.nodes) {
      const shopifyOrderId = gidTail(node.id);
      const address = node.shippingAddress;
      const order = await prisma.order.upsert({
        where: { storeId_shopifyOrderId: { storeId, shopifyOrderId } },
        create: {
          storeId,
          shopifyOrderId,
          name: node.name,
          email: node.email,
          createdAt: new Date(node.createdAt),
          financialStatus: node.displayFinancialStatus ?? "UNKNOWN",
          isTest: Boolean(node.test),
          fulfillmentStatus: node.displayFulfillmentStatus,
          total: node.originalTotalPriceSet?.shopMoney.amount ?? node.currentTotalPriceSet.shopMoney.amount,
          refunded: node.totalRefundedSet.shopMoney.amount,
          shippingName: address?.name,
          address1: address?.address1,
          address2: address?.address2,
          city: address?.city,
          province: address?.provinceCode,
          zip: address?.zip,
          country: address?.countryCodeV2,
        },
        update: {
          financialStatus: node.displayFinancialStatus ?? "UNKNOWN",
          isTest: Boolean(node.test),
          fulfillmentStatus: node.displayFulfillmentStatus,
          total: node.originalTotalPriceSet?.shopMoney.amount ?? node.currentTotalPriceSet.shopMoney.amount,
          refunded: node.totalRefundedSet.shopMoney.amount,
          shippingName: address?.name,
          address1: address?.address1,
          address2: address?.address2,
          city: address?.city,
          province: address?.provinceCode,
          zip: address?.zip,
          country: address?.countryCodeV2,
        },
      });
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } });
      await prisma.fulfillment.deleteMany({ where: { orderId: order.id } });
      const refundedByLine = new Map<string, number>();
      for (const refund of node.refunds ?? []) {
        for (const item of refund.refundLineItems.nodes) {
          const lineId = gidTail(item.lineItem.id);
          const amount = Number(item.subtotalSet.shopMoney.amount);
          refundedByLine.set(lineId, (refundedByLine.get(lineId) ?? 0) + amount);
        }
      }
      await prisma.orderLine.createMany({
        data: node.lineItems.nodes.map((line) => ({
          orderId: order.id,
          sku: line.sku || "",
          title: line.title,
          quantity: line.quantity,
          price: line.discountedUnitPriceAfterAllDiscountsSet?.shopMoney.amount ?? line.originalUnitPriceSet.shopMoney.amount,
          refunded: round2(refundedByLine.get(gidTail(line.id)) ?? 0),
        })),
      });
      await prisma.fulfillment.createMany({
        data: node.fulfillments.map((fulfillment) => ({
          orderId: order.id,
          status: fulfillment.status,
          shipmentStatus: fulfillment.displayStatus?.toLowerCase() ?? null,
          trackingNumber: fulfillment.trackingInfo[0]?.number ?? null,
          trackingCompany: fulfillment.trackingInfo[0]?.company ?? null,
          createdAt: new Date(fulfillment.createdAt),
          updatedAt: new Date(fulfillment.updatedAt),
        })),
      });
      orderCount += 1;
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    cursor = data.orders.pageInfo.endCursor;
  }

  await reapplyAllFulfilzCosts(storeId);
  await rebuildDailyFromOrders(storeId);
  return {
    source: "shopify",
    status: "success",
    message: `Pulled ${productCount} products and ${orderCount} orders with one paged GraphQL sync.`,
  };
}

export async function rebuildDailyFromOrders(storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  const timeZone = store?.timezone || "America/Los_Angeles";
  const today = storeToday(timeZone);
  const start = windowStart(today, ADS_HISTORY_DAYS);
  const since = new Date(`${shiftIsoForQuery(start)}T00:00:00.000Z`);
  const orders = await prisma.order.findMany({
    where: { storeId, createdAt: { gte: since } },
    include: { lines: true },
  });
  const byDay = new Map<string, typeof orders>();
  for (const order of orders) {
    const key = storeToday(timeZone, order.createdAt);
    if (key < start || key > today) continue;
    byDay.set(key, [...(byDay.get(key) ?? []), order]);
  }
  for (const [key, dayOrders] of byDay) {
    const revenue = round2(dayOrders.reduce((sum, order) => sum + Number(order.total), 0));
    const refunds = round2(dayOrders.reduce((sum, order) => sum + Number(order.refunded), 0));
    const cogs = round2(
      dayOrders.reduce(
        (sum, order) => sum + order.lines.reduce((lineSum, line) => lineSum + Number(line.cogs) * line.quantity, 0),
        0,
      ),
    );
    const fees = round2(revenue * 0.029 + dayOrders.length * 0.3);
    const existing = await prisma.dailyStat.findUnique({
      where: { storeId_date: { storeId, date: new Date(`${key}T00:00:00.000Z`) } },
    });
    const data = {
      revenue,
      orders: dayOrders.length,
      refunds,
      cogs,
      fees,
      sessions: existing?.sessions ?? Math.max(dayOrders.length * 40, 1),
      conversionRate: existing?.sessions
        ? dayOrders.length / existing.sessions
        : dayOrders.length / Math.max(dayOrders.length * 40, 1),
      adSpend: existing?.adSpend ?? 0,
      platformConversionValue: existing?.platformConversionValue ?? 0,
      clicks: existing?.clicks ?? 0,
      impressions: existing?.impressions ?? 0,
      atc: existing?.atc ?? 0,
      checkouts: existing?.checkouts ?? 0,
      purchases: existing?.purchases ?? 0,
      pageviews: existing?.pageviews ?? 0,
    };
    await prisma.dailyStat.upsert({
      where: { storeId_date: { storeId, date: new Date(`${key}T00:00:00.000Z`) } },
      create: { storeId, date: new Date(`${key}T00:00:00.000Z`), ...data },
      update: data,
    });
  }
}


function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function funnelFields(counts: FunnelCounts) {
  return {
    atc: round4(counts.atc),
    checkouts: round4(counts.checkouts),
    purchases: round4(counts.purchases),
    pageviews: round4(counts.pageviews),
  };
}

async function syncWeTrackedFunnel(options: {
  storeId: string;
  today: string;
  customerId: string;
  loginCustomerId?: string;
  accessToken: string;
  apiVersion?: string;
  offerIndex?: ReturnType<typeof buildOfferIndex<{ id: string; shopifyProductId: string; variants: { sku: string; shopifyVariantId: string }[] }>>;
}): Promise<{ operations: number; productLevel: boolean; d30: FunnelCounts; message: string; error?: string }> {
  let operations = 0;
  let productLevel = false;
  let productError: string | null = null;
  let productRaw: Record<string, unknown>[] = [];
  const search = (query: string) =>
    googleAdsSearch({
      customerId: options.customerId,
      loginCustomerId: options.loginCustomerId,
      accessToken: options.accessToken,
      query,
      apiVersion: options.apiVersion,
    });
  try {
    const productQuery = await search(shoppingConversionGaql(options.today));
    operations += productQuery.operations;
    productRaw = productQuery.rows;
    productLevel = toConversionRows(productRaw).some((row) => row.offerId);
    if (!productLevel && productRaw.length) {
      productError = "shopping_performance_view returned conversion rows without a product item id.";
    }
  } catch (error) {
    productError = error instanceof Error ? error.message : "Product-level conversion query failed.";
  }
  let accountRaw: Record<string, unknown>[] = [];
  try {
    const accountQuery = await search(customerConversionGaql(options.today));
    operations += accountQuery.operations;
    accountRaw = accountQuery.rows;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Account-level conversion query failed.";
    return { operations, productLevel: false, d30: emptyFunnel(), message: message, error: message };
  }
  const byDate = aggregateFunnelByDate(toConversionRows(accountRaw));
  for (const [date, counts] of byDate) {
    const day = new Date(`${date}T00:00:00.000Z`);
    const existing = await prisma.dailyStat.findUnique({ where: { storeId_date: { storeId: options.storeId, date: day } } });
    const fields = funnelFields(counts);
    if (existing) {
      await prisma.dailyStat.update({ where: { id: existing.id }, data: fields });
    } else {
      await prisma.dailyStat.create({
        data: {
          storeId: options.storeId,
          date: day,
          revenue: 0,
          orders: 0,
          refunds: 0,
          cogs: 0,
          fees: 0,
          sessions: 0,
          conversionRate: 0,
          adSpend: 0,
          platformConversionValue: 0,
          clicks: 0,
          impressions: 0,
          ...fields,
        },
      });
    }
  }
  // Zero out dates in the window that used to have funnel counts but disappeared (none expected).
  const start30 = windowStart(options.today, 30);
  const d30 = sumFunnelInRange(byDate, start30, options.today);
  let matchedProducts = 0;
  if (productLevel) {
    const index = options.offerIndex ?? buildOfferIndex(await prisma.product.findMany({ where: { storeId: options.storeId }, include: { variants: true } }));
    const byOffer = aggregateFunnelByOffer(toConversionRows(productRaw), options.today);
    const byProduct = new Map<string, { d7: FunnelCounts; d14: FunnelCounts; d30: FunnelCounts; life: FunnelCounts }>();
    for (const [offerId, windows] of byOffer) {
      const product = matchOfferToProduct(offerId, index);
      if (!product) continue;
      matchedProducts += 1;
      const current = byProduct.get(product.id) ?? { d7: emptyFunnel(), d14: emptyFunnel(), d30: emptyFunnel(), life: emptyFunnel() };
      for (const key of ["d7", "d14", "d30", "life"] as const) {
        current[key].atc += windows[key].atc;
        current[key].checkouts += windows[key].checkouts;
        current[key].purchases += windows[key].purchases;
        current[key].pageviews += windows[key].pageviews;
      }
      byProduct.set(product.id, current);
    }
    for (const [productId, windows] of byProduct) {
      for (const [windowDays, counts] of [[7, windows.d7], [14, windows.d14], [30, windows.d30], [0, windows.life]] as const) {
        const fields = { atc: round4(counts.atc), checkouts: round4(counts.checkouts), purchases: round4(counts.purchases) };
        const existing = await prisma.productAdMetric.findUnique({ where: { productId_windowDays: { productId, windowDays } } });
        if (existing) {
          await prisma.productAdMetric.update({ where: { id: existing.id }, data: fields });
        } else {
          await prisma.productAdMetric.create({
            data: { productId, windowDays, spend: 0, conversionValue: 0, clicks: 0, impressions: 0, ...fields },
          });
        }
      }
    }
  }
  const clicks30 = (
    await prisma.dailyStat.findMany({
      where: { storeId: options.storeId, date: { gte: new Date(`${start30}T00:00:00.000Z`), lte: new Date(`${options.today}T00:00:00.000Z`) } },
    })
  ).reduce((sum, day) => sum + day.clicks, 0);
  const atcRate = eventRate(d30.atc, clicks30);
  await prisma.setting.upsert({
    where: { key: "googleAdsFunnelLastSync" },
    create: { key: "googleAdsFunnelLastSync", value: { at: new Date().toISOString(), productLevel, d30, productError } },
    update: { value: { at: new Date().toISOString(), productLevel, d30, productError } },
  });
  const level = productLevel
    ? `Per-product funnel matched ${matchedProducts} offer ids.`
    : `Product-level conversion actions are not available (${productError ?? "no product item ids"}); Overview uses the account totals.`;
  const message = `WeTracked 30D (ad-attributed, not all store traffic): ${round4(d30.atc)} add to cart, ${round4(d30.checkouts)} checkouts, ${round4(d30.purchases)} purchases, ${round4(d30.pageviews)} pageviews${atcRate == null ? "" : `, ATC rate ${(atcRate * 100).toFixed(1)}%`}. ${level}`;
  return { operations, productLevel, d30, message };
}

async function syncGoogle(storeId: string, timeZone: string): Promise<SyncNote> {
  const config = googleAdsConfigFromEnv();
  const mode = googleAdsAuthMode(config);
  if (mode === "unconfigured") {
    return {
      source: "google_ads",
      status: "skipped",
      message:
        "Google Ads is not connected. Add a service account JSON and customer id. A developer token is not used.",
    };
  }
  const last = await prisma.setting.findUnique({ where: { key: "googleAdsLastSync" } });
  const lastMs = typeof last?.value === "string" ? Date.parse(last.value) : 0;
  const funnelLast = await prisma.setting.findUnique({ where: { key: "googleAdsFunnelLastSync" } });
  const recentCore = Boolean(lastMs && Date.now() - lastMs < MIN_SYNC_MINUTES * 60 * 1000);
  const needsFunnel = !funnelLast;
  if (recentCore && !needsFunnel) {
    return {
      source: "google_ads",
      status: "skipped",
      message: `Google Ads was pulled ${Math.round((Date.now() - lastMs) / 60000)} minutes ago. Explorer access is about ${EXPLORER_DAILY_OPERATION_LIMIT.toLocaleString("en-US")} operations a day, so the next Ads sync waits until 30 minutes have passed.`,
    };
  }
  const quota = await quotaToday();
  if (!quotaAllows(quota.operations, recentCore ? 2 : 4)) {
    return {
      source: "google_ads",
      status: "skipped",
      message: `Explorer quota is exhausted for today (${quota.operations} operations recorded).`,
    };
  }
  if (!isGoogleAdsCustomerId(config.customerId)) {
    return {
      source: "google_ads",
      status: "error",
      message:
        "GOOGLE_ADS_CUSTOMER_ID must be the 10-digit Google Ads account number from the Google Ads UI (dashes optional). The value set now is not a customer ID — a service account key id or other hex string will not work.",
    };
  }
  const token = await getGoogleAdsAccessToken({ config, cache: prismaTokenCache() });
  const today = storeToday(timeZone || "America/Los_Angeles");
  if (recentCore && needsFunnel) {
    const funnel = await syncWeTrackedFunnel({
      storeId,
      today,
      customerId: config.customerId as string,
      loginCustomerId: config.loginCustomerId,
      accessToken: token.accessToken,
      apiVersion: config.apiVersion,
    });
    await saveQuota(quota.date, quota.operations + funnel.operations);
    return {
      source: "google_ads",
      status: funnel.error ? "error" : "success",
      message: `Spend reports were pulled ${Math.round((Date.now() - lastMs) / 60000)} minutes ago, so only the WeTracked conversion funnel was refreshed. ${funnel.message}`,
    };
  }
  const shopping = await googleAdsSearch({
    customerId: config.customerId as string,
    loginCustomerId: config.loginCustomerId,
    accessToken: token.accessToken,
    query: shoppingPerformanceGaql(today),
    apiVersion: config.apiVersion,
  });
  const campaigns = await googleAdsSearch({
    customerId: config.customerId as string,
    loginCustomerId: config.loginCustomerId,
    accessToken: token.accessToken,
    query: campaignDailyGaql(today),
    apiVersion: config.apiVersion,
  });
  const byOffer = aggregateByOffer(toShoppingRows(shopping.rows), today);
  const products = await prisma.product.findMany({
    where: { storeId },
    include: { variants: true },
  });
  const index = buildOfferIndex(products);
  const empty = (): WindowMetrics => ({ spend: 0, conversionValue: 0, clicks: 0, impressions: 0 });
  const byProduct = new Map<
    string,
    { d7: WindowMetrics; d14: WindowMetrics; d30: WindowMetrics; life: WindowMetrics; firstDate: string | null }
  >();
  let matched = 0;
  for (const [offerId, windows] of byOffer) {
    const product = matchOfferToProduct(offerId, index);
    if (!product) continue;
    matched += 1;
    const current = byProduct.get(product.id) ?? { d7: empty(), d14: empty(), d30: empty(), life: empty(), firstDate: null };
    for (const key of ["d7", "d14", "d30", "life"] as const) {
      current[key].spend += windows[key].spend;
      current[key].conversionValue += windows[key].conversionValue;
      current[key].clicks += windows[key].clicks;
      current[key].impressions += windows[key].impressions;
    }
    if (windows.firstDate && (current.firstDate == null || windows.firstDate < current.firstDate)) {
      current.firstDate = windows.firstDate;
    }
    byProduct.set(product.id, current);
  }
  for (const [productId, windows] of byProduct) {
    await prisma.product.update({
      where: { id: productId },
      data: { adDays: windows.firstDate ? inclusiveDays(windows.firstDate, today) : 0 },
    });
    // windowDays 0 = lifetime (the full pulled history, which covers the account since launch).
    for (const [windowDays, metric] of [
      [7, windows.d7],
      [14, windows.d14],
      [30, windows.d30],
      [0, windows.life],
    ] as const) {
      await prisma.productAdMetric.upsert({
        where: { productId_windowDays: { productId, windowDays } },
        create: {
          productId,
          windowDays,
          spend: round2(metric.spend),
          conversionValue: round2(metric.conversionValue),
          clicks: metric.clicks,
          impressions: metric.impressions,
        },
        update: {
          spend: round2(metric.spend),
          conversionValue: round2(metric.conversionValue),
          clicks: metric.clicks,
          impressions: metric.impressions,
          capturedAt: new Date(),
        },
      });
    }
  }
  for (const day of toCampaignDaily(campaigns.rows)) {
    const date = new Date(`${day.date}T00:00:00.000Z`);
    const existing = await prisma.dailyStat.findUnique({
      where: { storeId_date: { storeId, date } },
    });
    await prisma.dailyStat.upsert({
      where: { storeId_date: { storeId, date } },
      create: {
        storeId,
        date,
        revenue: 0,
        orders: 0,
        refunds: 0,
        cogs: 0,
        fees: 0,
        sessions: 0,
        conversionRate: 0,
        adSpend: round2(day.spend),
        platformConversionValue: round2(day.conversionValue),
        clicks: day.clicks,
        impressions: day.impressions,
      },
      update: {
        adSpend: round2(day.spend),
        platformConversionValue: round2(day.conversionValue),
        clicks: day.clicks,
        impressions: day.impressions,
        revenue: existing?.revenue,
      },
    });
  }
  const funnel = await syncWeTrackedFunnel({
    storeId,
    today,
    customerId: config.customerId as string,
    loginCustomerId: config.loginCustomerId,
    accessToken: token.accessToken,
    apiVersion: config.apiVersion,
    offerIndex: index,
  });
  const operations = shopping.operations + campaigns.operations + funnel.operations;
  await saveQuota(quota.date, quota.operations + operations);
  await prisma.setting.upsert({
    where: { key: "googleAdsLastSync" },
    create: { key: "googleAdsLastSync", value: new Date().toISOString() },
    update: { value: new Date().toISOString() },
  });
  return {
    source: "google_ads",
    status: funnel.error ? "error" : "success",
    message: `Ran ${2 + (funnel.operations)} GAQL reports (shopping_performance_view, campaign, and WeTracked conversion actions, ${today} and the ${ADS_HISTORY_DAYS - 1} days before it) via ${token.mode === "service_account" ? "service account" : "OAuth refresh token"}. Matched ${matched} of ${byOffer.size} offer ids to Shopify products. ${funnel.message} Operations today: ${quota.operations + operations} / ${EXPLORER_DAILY_OPERATION_LIMIT}.`,
  };
}

async function syncFulfilz(storeId: string): Promise<SyncNote> {
  const supplier = getSupplier();
  if (!supplier.configured()) {
    const last = await prisma.fulfilzSnapshot.findFirst({
      where: { storeId },
      orderBy: { capturedAt: "desc" },
    });
    if (last) {
      return {
        source: "fulfilz",
        status: "success",
        message: `Fulfilz costs last imported ${last.capturedAt.toISOString()}. Balance ${last.balance}. There is no Fulfilz API; costs arrive via POST /api/import/fulfilz.`,
      };
    }
    return {
      source: "fulfilz",
      status: "skipped",
      message: "Fulfilz is not connected. Enter costs manually, import a CSV, or POST /api/import/fulfilz.",
    };
  }
  const rows = await supplier.fetchLandedCosts();
  let updated = 0;
  for (const row of rows) {
    const result = await prisma.variant.updateMany({
      where: { sku: row.sku, product: { storeId } },
      data: { landedCost: row.landedCost, costSource: "fulfilz" },
    });
    updated += result.count;
  }
  return {
    source: "fulfilz",
    status: "success",
    message: `Updated landed cost on ${updated} variants from Fulfilz.`,
  };
}

/**
 * Add-to-cart rate from Shopify Analytics via ShopifyQL (needs the read_reports scope).
 * Saved to the shopifyAnalytics setting; when unavailable the reason is saved so the UI can show a dash and say why.
 */
async function syncShopifyAnalytics(): Promise<SyncNote> {
  const config = shopifyConfigFromEnv();
  if (shopifyAuthMode(config) === "unconfigured") {
    return { source: "shopify_analytics", status: "skipped", message: "Shopify is not connected." };
  }
  const queries = [
    "FROM sessions SHOW sessions, sessions_with_cart_additions SINCE -30d UNTIL today",
    "FROM sessions SHOW sessions, added_to_cart_rate SINCE -30d UNTIL today",
  ];
  let lastError = "";
  for (const shopifyql of queries) {
    try {
      const data = await shopifyGraphql<{
        shopifyqlQuery: {
          tableData?: { columns: { name: string }[]; rows: unknown } | null;
          parseErrors?: unknown;
        } | null;
      }>(
        `query Q($q: String!) { shopifyqlQuery(query: $q) { tableData { columns { name } rows } parseErrors } }`,
        { q: shopifyql },
      );
      const result = data.shopifyqlQuery;
      const errors = result?.parseErrors;
      if (errors && (!Array.isArray(errors) || errors.length)) {
        lastError = `ShopifyQL: ${JSON.stringify(errors).slice(0, 300)}`;
        continue;
      }
      const columns = result?.tableData?.columns?.map((c) => c.name) ?? [];
      const rawRows = result?.tableData?.rows;
      const rows: unknown[] = Array.isArray(rawRows) ? rawRows : typeof rawRows === "string" ? JSON.parse(rawRows) : [];
      const first = rows[0];
      const pick = (name: string): number | null => {
        if (first == null) return null;
        if (Array.isArray(first)) {
          const i = columns.indexOf(name);
          return i >= 0 ? Number(first[i]) : null;
        }
        const v = (first as Record<string, unknown>)[name];
        return v == null ? null : Number(v);
      };
      const sessions = pick("sessions");
      const carts = pick("sessions_with_cart_additions");
      const rate = pick("added_to_cart_rate");
      const atcRate = rate != null && Number.isFinite(rate) ? (rate > 1 ? rate / 100 : rate) : sessions && carts != null ? carts / sessions : null;
      if (atcRate == null || !Number.isFinite(atcRate)) {
        lastError = `ShopifyQL returned no add-to-cart figure (columns: ${columns.join(", ") || "none"}).`;
        continue;
      }
      const value = { status: "ok", atcRate, sessions, cartSessions: carts, window: "last 30 days", at: new Date().toISOString() };
      await prisma.setting.upsert({
        where: { key: "shopifyAnalytics" },
        create: { key: "shopifyAnalytics", value },
        update: { value },
      });
      return { source: "shopify_analytics", status: "success", message: `Add-to-cart rate ${(atcRate * 100).toFixed(2)}% over the last 30 days.` };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "ShopifyQL failed";
    }
  }
  const scopeHint = /access|scope|denied|read_reports/i.test(lastError)
    ? " The Shopify app needs the read_reports scope for Analytics."
    : "";
  const value = { status: "unavailable", message: `${lastError}${scopeHint}`.slice(0, 500), at: new Date().toISOString() };
  await prisma.setting.upsert({
    where: { key: "shopifyAnalytics" },
    create: { key: "shopifyAnalytics", value },
    update: { value },
  });
  return { source: "shopify_analytics", status: "skipped", message: value.message };
}

export async function runSync(trigger: "manual" | "cron" | "demo") {
  const started = new Date();
  if (isDemoMode()) {
    const run = await prisma.syncRun.create({
      data: {
        source: trigger,
        status: "success",
        message: "Demo mode is on, so this sync did not call Shopify, Google Ads, or Fulfilz.",
        startedAt: started,
        finishedAt: new Date(),
      },
    });
    return { id: run.id, status: "success" as const, notes: [run.message] };
  }
  const origin = await prisma.setting.findUnique({ where: { key: "dataOrigin" } });
  if (origin?.value === "demo") {
    const message =
      "Demo snapshots are still in the database. Clear them from Admin before a live sync so seeded numbers are not mixed with the store.";
    await prisma.syncRun.create({
      data: { source: trigger, status: "skipped", message, startedAt: started, finishedAt: new Date() },
    });
    return { id: "", status: "skipped" as const, notes: [message] };
  }

  const store = await ensureStore();
  const notes: SyncNote[] = [];
  const tasks: { source: SyncNote["source"]; run: () => Promise<SyncNote> }[] = [
    { source: "shopify", run: () => syncShopify(store.id) },
    { source: "google_ads", run: () => syncGoogle(store.id, store.timezone) },
    { source: "fulfilz", run: () => syncFulfilz(store.id) },
    { source: "shopify_analytics", run: () => syncShopifyAnalytics() },
    {
      source: "product_rules",
      run: async () => {
        const summary = await runProductRules(store.id, trigger === "cron" ? "cron" : "manual");
        return {
          source: "product_rules",
          status: "success" as const,
          message: `${summary.suggestions} rule suggestions (${summary.created} new, ${summary.updated} refreshed, ${summary.expired} expired). ${summary.compareAtPct == null ? "" : `${summary.compareAtPct.toFixed(0)}% of active products have a compare-at.`}`,
        };
      },
    },
  ];
  for (const task of tasks) {
    try {
      notes.push(await task.run());
    } catch (error) {
      notes.push({
        source: task.source,
        status: "error",
        message: error instanceof Error ? error.message : "Sync failed",
      });
    }
  }
  const ok = notes.some((note) => note.status === "success");
  if (ok) {
    await prisma.setting.upsert({
      where: { key: "dataOrigin" },
      create: { key: "dataOrigin", value: "live" },
      update: { value: "live" },
    });
  }
  const message = notes.map((note) => `${note.source}: ${note.message}`).join("\n");
  const run = await prisma.syncRun.create({
    data: {
      storeId: store.id,
      source: trigger,
      status: notes.some((note) => note.status === "error") ? "error" : "success",
      message,
      startedAt: started,
      finishedAt: new Date(),
    },
  });
  return { id: run.id, status: run.status, notes: notes.map((note) => note.message) };
}
