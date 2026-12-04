import { prisma } from "@/lib/db";
import { isDemoMode, env, googleAdsConfigFromEnv } from "@/lib/env";
import { num, dateKey } from "@/lib/format";
import {
  cogsPercent,
  cpc,
  ctr,
  paymentFees,
  productCheckFlags,
  profitFigures,
  roas,
  roasDirection,
  suggestPrice,
  winningCategories,
  isZombie,
  daysLive,
} from "@/lib/calculations";
import { classifyShipment } from "@/lib/tracking";
import { mergeSettings, type AppSettings } from "@/lib/settings";
import { ADS_HISTORY_DAYS, googleAdsAuthMode, parseServiceAccountJson, storeToday, windowStart, eventRate } from "@/lib/google-ads-core";
import { shopifyConnection } from "@/lib/shopify";
import { getSupplier } from "@/lib/supplier";
import { titleIssues } from "@/lib/titles";
import { ALL_TABS } from "@/lib/tabs";
import { botEnvNames } from "@/lib/bots";
import { daysInRange, resolveDateRange } from "@/lib/date-range";
import { isOpenCsStatus } from "@/lib/cs-rundown";
import { netRevenueByProduct } from "@/lib/net-revenue";
import { buildFulfilzOrderCogs } from "@/lib/fulfilz-import";
import { breakEvenRoas, RULE_LABELS, sellingPriceOf, spendPctOfPrice } from "@/lib/product-rules";
import { evaluateStore, getRuleSettings, getTitleSettings, loadRuleInputs } from "@/lib/product-rules-run";
import { adTagFor, type AdTag } from "@/lib/product-tags";
import { buildProductsSnapshot, readProductsSnapshot } from "@/lib/product-snapshot";

export type Visibility = "demo" | "live" | "blocked";

export async function getVisibility(): Promise<Visibility> {
  if (isDemoMode()) return "demo";
  const origin = await prisma.setting.findUnique({ where: { key: "dataOrigin" } });
  if (origin?.value === "demo") return "blocked";
  return "live";
}

export async function getSettings(): Promise<AppSettings> {
  const row = await prisma.setting.findUnique({ where: { key: "thresholds" } });
  return mergeSettings(row?.value);
}

function windowOf(
  metrics: { windowDays: number; spend: unknown; conversionValue: unknown; clicks: number; impressions: number; refunds: unknown; atc?: unknown; checkouts?: unknown; purchases?: unknown }[],
  days: number,
) {
  const row = metrics.find((metric) => metric.windowDays === days);
  const clicks = row?.clicks ?? 0;
  const atc = num(row?.atc);
  const checkouts = num(row?.checkouts);
  return {
    spend: num(row?.spend),
    conversionValue: num(row?.conversionValue),
    clicks,
    impressions: row?.impressions ?? 0,
    refunds: num(row?.refunds),
    atc,
    checkouts,
    purchases: num(row?.purchases),
    atcRate: eventRate(atc, clicks),
    checkoutRate: eventRate(checkouts, clicks),
  };
}

function productRows(
  products: {
    id: string;
    title: string;
    status: string;
    productType: string;
    tags: string[];
    adDays: number;
    publishedAt: Date | null;
    shopifyProductId: string;
    variants: {
      id: string;
      sku: string;
      title: string;
      price: unknown;
      landedCost: unknown;
      costSource: string | null;
      shopifyVariantId: string;
      inventoryQty: number;
    }[];
    metrics: { windowDays: number; spend: unknown; conversionValue: unknown; clicks: number; impressions: number; refunds: unknown; atc?: unknown; checkouts?: unknown; purchases?: unknown }[];
  }[],
  nets: Map<string, { d7: number; d14: number; d30: number }> = new Map(),
) {
  return products.map((product) => {
    const d7 = windowOf(product.metrics, 7);
    const d14 = windowOf(product.metrics, 14);
    const d30 = windowOf(product.metrics, 30);
    const primary = product.variants[0];
    const net = nets.get(product.id) ?? { d7: 0, d14: 0, d30: 0 };
    const roas7 = roas(net.d7, d7.spend);
    const roas14 = roas(net.d14, d14.spend);
    const roas30 = roas(net.d30, d30.spend);
    const platformRoas7 = roas(d7.conversionValue, d7.spend);
    const platformRoas14 = roas(d14.conversionValue, d14.spend);
    const platformRoas30 = roas(d30.conversionValue, d30.spend);
    const priced = sellingPriceOf(product.variants.map((variant) => ({ price: num(variant.price) })));
    return {
      id: product.id,
      shopifyProductId: product.shopifyProductId,
      title: product.title,
      status: product.status,
      productType: product.productType,
      tags: product.tags,
      adDays: product.adDays,
      publishedAt: product.publishedAt?.toISOString() ?? null,
      variantCount: product.variants.length,
      variants: product.variants.map((variant) => {
        const price = num(variant.price);
        const landed = variant.landedCost == null ? null : num(variant.landedCost);
        return {
          id: variant.id,
          sku: variant.sku,
          title: variant.title,
          price,
          landedCost: landed,
          cogsPercent: landed == null ? null : cogsPercent(landed, price),
          costSource: variant.costSource,
          shopifyVariantId: variant.shopifyVariantId,
          inventoryQty: variant.inventoryQty,
          suggestedPrice: landed == null ? null : suggestPrice(landed, 35),
        };
      }),
      sellingPrice: priced.min,
      priceMax: priced.max,
      cost: primary?.landedCost == null ? null : num(primary.landedCost),
      price: primary ? num(primary.price) : 0,
      refunds: d30.refunds,
      clicks: d30.clicks,
      impressions: d30.impressions,
      ctr: ctr(d30.clicks, d30.impressions),
      cpc: cpc(d30.spend, d30.clicks),
      d7: { ...d7, netRevenue: net.d7, roas: roas7, platformRoas: platformRoas7, cpc: cpc(d7.spend, d7.clicks), spendPct: spendPctOfPrice(d7.spend, priced.min) },
      d14: { ...d14, netRevenue: net.d14, roas: roas14, platformRoas: platformRoas14, cpc: cpc(d14.spend, d14.clicks), spendPct: spendPctOfPrice(d14.spend, priced.min) },
      d30: { ...d30, netRevenue: net.d30, roas: roas30, platformRoas: platformRoas30, cpc: cpc(d30.spend, d30.clicks), spendPct: spendPctOfPrice(d30.spend, priced.min) },
      direction: roasDirection(roas7, roas30),
    };
  });
}

type ProductRow = ReturnType<typeof productRows>[number];
type CatalogRow = ProductRow & { storeId: string; storeName: string };

async function catalog() {
  const visibility = await getVisibility();
  const settings = await getSettings();
  if (visibility === "blocked") {
    return { visibility, settings, stores: [], rows: [] as CatalogRow[], keywords: [] };
  }
  const stores = await prisma.store.findMany({
    orderBy: { name: "asc" },
    include: {
      products: { include: { variants: true, metrics: true }, orderBy: { title: "asc" } },
      dailyStats: { orderBy: { date: "asc" } },
      orders: {
        include: { lines: true, fulfillments: true },
        orderBy: { createdAt: "desc" },
      },
      issues: { orderBy: { createdAt: "desc" } },
      changes: { orderBy: { occurredAt: "desc" } },
      proposals: { orderBy: { createdAt: "desc" } },
      notes: { orderBy: { notedAt: "desc" } },
    },
  });
  const rows = stores.flatMap((store) => {
    const today = storeToday(store.timezone || "America/Los_Angeles");
    const nets = netRevenueByProduct(store.products, store.orders, today, store.timezone || "America/Los_Angeles");
    return productRows(store.products, nets).map((row) => ({ ...row, storeId: store.id, storeName: store.name }));
  });
  const keywords = await prisma.keywordVolume.findMany({ orderBy: { avgMonthlySearches: "desc" } });
  return { visibility, settings, stores, rows, keywords };
}

export function integrationSummary() {
  const google = googleAdsConfigFromEnv();
  const mode = googleAdsAuthMode(google);
  let serviceAccountEmail: string | null = null;
  let serviceAccountError: string | null = null;
  if (google.serviceAccountJson) {
    try {
      serviceAccountEmail = parseServiceAccountJson(google.serviceAccountJson).client_email;
    } catch (error) {
      serviceAccountError = error instanceof Error ? error.message : "Invalid service account JSON";
    }
  }
  return {
    shopify: shopifyConnection(),
    googleAds: {
      mode,
      customerId: google.customerId ?? null,
      loginCustomerId: google.loginCustomerId ?? null,
      serviceAccountEmail,
      serviceAccountError,
      developerTokenUsed: false,
      oauthFallbackReady: Boolean(google.clientId && google.clientSecret && google.refreshToken),
    },
    maps: Boolean(env("GOOGLE_MAPS_API_KEY")),
    fulfilz: getSupplier().configured(),
    merchantId: env("GOOGLE_MERCHANT_ID") ?? null,
  };
}

export async function getShell() {
  const visibility = await getVisibility();
  const last = await prisma.syncRun.findFirst({ orderBy: { startedAt: "desc" } });
  const quota = await prisma.setting.findUnique({ where: { key: "googleAdsQuota" } });
  return {
    visibility,
    demo: isDemoMode(),
    lastSync: last
      ? {
          at: (last.finishedAt ?? last.startedAt).toISOString(),
          status: last.status,
          message: last.message,
          source: last.source,
        }
      : null,
    quota: (quota?.value ?? null) as { date?: string; operations?: number } | null,
    integrations: integrationSummary(),
  };
}

function moneyDays(
  stats: {
    date: Date;
    revenue: unknown;
    orders: number;
    refunds: unknown;
    adSpend: unknown;
    cogs: unknown;
    fees: unknown;
    sessions: number;
    conversionRate: unknown;
    platformConversionValue: unknown;
    clicks?: number;
    impressions?: number;
    atc?: unknown;
    checkouts?: unknown;
    purchases?: unknown;
    pageviews?: unknown;
  }[],
) {
  return stats.map((day) => ({
    date: dateKey(day.date),
    orders: day.orders,
    sessions: day.sessions,
    conversionRate: num(day.conversionRate),
    platformConversionValue: num(day.platformConversionValue),
    clicks: day.clicks ?? 0,
    impressions: day.impressions ?? 0,
    atc: num(day.atc),
    checkouts: num(day.checkouts),
    purchases: num(day.purchases),
    pageviews: num(day.pageviews),
    ...(() => {
      const figures = profitFigures({
        revenue: num(day.revenue),
        cogs: num(day.cogs),
        adSpend: num(day.adSpend),
        fees: num(day.fees),
        refunds: num(day.refunds),
      });
      return { ...figures, netRevenue: figures.revenue - figures.refunds };
    })(),
  }));
}


export type AnalyticsState =
  | { status: "ok"; atcRate: number; sessions: number | null; cartSessions: number | null; window: string; at: string }
  | { status: "unavailable"; message: string; at: string }
  | null;

export async function getShopifyAnalytics(): Promise<AnalyticsState> {
  const row = await prisma.setting.findUnique({ where: { key: "shopifyAnalytics" } });
  return (row?.value ?? null) as AnalyticsState;
}

export async function getFulfilzStatus(storeId?: string) {
  const snapshot = await prisma.fulfilzSnapshot.findFirst({
    where: storeId ? { storeId } : {},
    orderBy: { capturedAt: "desc" },
  });
  if (!snapshot) return null;
  return {
    balance: num(snapshot.balance),
    capturedAt: snapshot.capturedAt.toISOString(),
    importedAt: snapshot.createdAt.toISOString(),
  };
}

export async function getCsRundownFeed(storeId?: string) {
  const rundowns = await prisma.csRundown.findMany({
    where: storeId ? { storeId } : {},
    include: { items: true },
    orderBy: { date: "desc" },
    take: 30,
  });
  const mapped = rundowns.map((row) => ({
    id: row.id,
    date: row.date.toISOString().slice(0, 10),
    summary: row.summary,
    items: row.items.map((item) => ({
      id: item.id,
      type: item.type,
      customer: item.customer,
      orderName: item.orderName,
      status: item.status,
      note: item.note,
      link: item.link,
      open: isOpenCsStatus(item.status),
    })),
    openItems: row.items.filter((item) => isOpenCsStatus(item.status)).length,
  }));
  return {
    latest: mapped[0] ?? null,
    history: mapped.slice(1),
    openItems: mapped[0]?.openItems ?? 0,
  };
}

export async function getOverview(params: { range?: string | null; from?: string | null; to?: string | null } = {}) {
  const data = await catalog();
  const timeZone = data.stores[0]?.timezone ?? "America/Los_Angeles";
  const today = storeToday(timeZone);
  const range = resolveDateRange(params, today);
  const cards = data.stores.map((store) => {
    const days = daysInRange(moneyDays(store.dailyStats), range.start, range.end);
    const revenue = days.reduce((sum, day) => sum + day.netRevenue, 0);
    const adSpend = days.reduce((sum, day) => sum + day.adSpend, 0);
    const platformConversionValue = days.reduce((sum, day) => sum + day.platformConversionValue, 0);
    const profit = days.reduce((sum, day) => sum + day.profit, 0);
    const orders = days.reduce((sum, day) => sum + day.orders, 0);
    const clicks = days.reduce((sum, day) => sum + day.clicks, 0);
    const impressions = days.reduce((sum, day) => sum + day.impressions, 0);
    const atc = days.reduce((sum, day) => sum + day.atc, 0);
    const checkouts = days.reduce((sum, day) => sum + day.checkouts, 0);
    const purchases = days.reduce((sum, day) => sum + day.purchases, 0);
    const cogs = days.reduce((sum, day) => sum + day.cogs, 0);
    return {
      id: store.id,
      name: store.name,
      domain: store.domain,
      myshopifyDomain: store.myshopifyDomain,
      currency: store.currency,
      country: store.country,
      products: store.products.length,
      openIssues: store.issues.filter((issue) => issue.status === "pending").length,
      days: days.map((day) => ({
        date: day.date,
        revenue: day.netRevenue,
        adSpend: day.adSpend,
        profit: day.profit,
      })),
      totals: {
        revenue,
        orders,
        adSpend,
        platformConversionValue,
        profit,
        roas: roas(revenue, adSpend),
        platformRoas: roas(platformConversionValue, adSpend),
        clicks,
        impressions,
        atc,
        checkouts,
        purchases,
        atcRate: eventRate(atc, clicks),
        checkoutRate: eventRate(checkouts, clicks),
        cpc: cpc(adSpend, clicks),
        cogs,
        breakEvenRoas: cogs > 0 ? breakEvenRoas(revenue, cogs) : null,
        profitPct: revenue > 0 ? (profit / revenue) * 100 : null,
      },
    };
  });
  const fulfilz = await getFulfilzStatus(data.stores[0]?.id);
  const cs = await getCsRundownFeed(data.stores[0]?.id);
  const analytics = await getShopifyAnalytics();
  return {
    visibility: data.visibility,
    analytics,
    today,
    minDate: windowStart(today, ADS_HISTORY_DAYS),
    range,
    cards,
    fulfilz,
    cs,
  };
}

export async function getStoreDetail() {
  const data = await catalog();
  return {
    visibility: data.visibility,
    stores: data.stores.map((store) => {
      const days = moneyDays(store.dailyStats);
      const rows = data.rows.filter((row) => row.storeId === store.id);
      const top = [...rows].sort((a, b) => b.d30.conversionValue - a.d30.conversionValue).slice(0, 5);
      const fulfilled = store.orders.filter((order) => order.fulfillmentStatus === "FULFILLED").length;
      return {
        id: store.id,
        name: store.name,
        domain: store.domain,
        myshopifyDomain: store.myshopifyDomain,
        currency: store.currency,
        country: store.country,
        timezone: store.timezone,
        productCount: store.products.length,
        activeCount: store.products.filter((product) => product.status === "ACTIVE").length,
        orderCount: store.orders.length,
        fulfilled,
        openIssues: store.issues.filter((issue) => issue.status === "pending").length,
        days,
        top: top.map((row) => ({ title: row.title, roas: row.d30.roas, cv: row.d30.conversionValue })),
      };
    }),
  };
}

export async function getAds() {
  const data = await catalog();
  const tags = [...new Set(data.rows.flatMap((row) => row.tags))].sort();
  const rules = await getRuleSettings();
  const life = new Map<string, { spend: number; sales: number; netRevenue: number; tag: AdTag | null; reason: string | null; action: string | null }>();
  for (const store of data.stores) {
    const { inputs } = await loadRuleInputs(store.id);
    for (const row of inputs) {
      const price = sellingPriceOf(row.input.variants).min;
      const result = adTagFor(
        { status: row.input.status, spend: row.input.spend, sales: row.input.sales, netRevenue: row.input.netRevenue, price, adDays: row.product.adDays },
        rules,
      );
      life.set(row.product.id, { spend: row.input.spend, sales: row.input.sales, netRevenue: row.input.netRevenue, tag: result.tag, reason: result.reason, action: result.action });
    }
  }
  const rows = data.rows.map((row) => {
    const l = life.get(row.id);
    return {
      ...row,
      adTag: l?.tag ?? null,
      adTagReason: l?.reason ?? null,
      adTagAction: l?.action ?? null,
      lifeSpend: l?.spend ?? 0,
      lifeSales: l?.sales ?? 0,
    };
  });
  const funnel = await prisma.setting.findUnique({ where: { key: "googleAdsFunnelLastSync" } });
  const funnelMeta = (funnel?.value ?? null) as { productLevel?: boolean; d30?: { atc: number; checkouts: number; purchases: number; pageviews: number } } | null;
  return {
    visibility: data.visibility,
    google: integrationSummary().googleAds,
    rows,
    tags,
    funnelProductLevel: funnelMeta?.productLevel ?? null,
    funnelD30: funnelMeta?.d30 ?? null,
  };
}

export async function getProductsTab() {
  const data = await catalog();
  const rules = await getRuleSettings();
  let snapshot = await readProductsSnapshot();
  if (!snapshot && data.stores[0]) snapshot = await buildProductsSnapshot(data.stores[0].id, "first_view");
  return { visibility: data.visibility, rules, snapshot };
}

export async function getPerformance() {
  const data = await catalog();
  return {
    visibility: data.visibility,
    google: integrationSummary().googleAds,
    stores: data.stores.map((store) => {
      const days = moneyDays(store.dailyStats);
      const sum = (slice: typeof days) => {
        const revenue = slice.reduce((total, day) => total + day.netRevenue, 0);
        const adSpend = slice.reduce((total, day) => total + day.adSpend, 0);
        const platform = slice.reduce((total, day) => total + day.platformConversionValue, 0);
        const clicks = slice.reduce((total, day) => total + day.clicks, 0);
        const atc = slice.reduce((total, day) => total + day.atc, 0);
        const checkouts = slice.reduce((total, day) => total + day.checkouts, 0);
        return {
          revenue,
          adSpend,
          platform,
          clicks,
          atc,
          checkouts,
          atcRate: eventRate(atc, clicks),
          checkoutRate: eventRate(checkouts, clicks),
          roas: roas(revenue, adSpend),
          platformRoas: roas(platform, adSpend),
        };
      };
      return {
        id: store.id,
        name: store.name,
        today: sum(days.slice(-1)),
        d7: sum(days.slice(-7)),
        d14: sum(days.slice(-14)),
        d30: sum(days.slice(-30)),
        direction: roasDirection(sum(days.slice(-7)).roas, sum(days.slice(-30)).roas),
        days: days.map((day) => ({ date: day.date, revenue: day.revenue, adSpend: day.adSpend })),
      };
    }),
  };
}

export async function getProfit() {
  const data = await catalog();
  return {
    visibility: data.visibility,
    fees: data.settings.fees,
    stores: data.stores.map((store) => {
      const days = moneyDays(store.dailyStats);
      const byProduct = new Map<string, { title: string; revenue: number; cogs: number; refunds: number }>();
      for (const order of store.orders) {
        for (const line of order.lines) {
          const current = byProduct.get(line.sku) ?? { title: line.title, revenue: 0, cogs: 0, refunds: 0 };
          current.revenue += num(line.price) * line.quantity;
          current.cogs += num(line.cogs) * line.quantity;
          byProduct.set(line.sku, current);
        }
        if (order.refunded && order.lines[0]) {
          const current = byProduct.get(order.lines[0].sku);
          if (current) current.refunds += num(order.refunded);
        }
      }
      const spendByTitle = new Map(data.rows.filter((row) => row.storeId === store.id).map((row) => [row.title.split(" / ")[0], row.d30.spend]));
      const products = [...byProduct.entries()].map(([sku, row]) => {
        const adSpend = [...spendByTitle.entries()].find(([title]) => row.title.startsWith(title))?.[1] ?? 0;
        const fees = paymentFees(row.revenue, 1, data.settings.fees.rate, 0);
        const figures = profitFigures({ ...row, adSpend, fees });
        const net = row.revenue - row.refunds;
        return {
          sku,
          title: row.title,
          ...figures,
          breakEvenRoas: row.cogs > 0 ? breakEvenRoas(net, row.cogs) : null,
          roas: adSpend > 0 ? net / adSpend : null,
          profitPct: net > 0 ? (figures.profit / net) * 100 : null,
        };
      });
      return { id: store.id, name: store.name, days, products };
    }),
    analytics: await getShopifyAnalytics(),
  };
}

export async function getBackend() {
  const data = await catalog();
  const issues = data.stores.flatMap((store) =>
    store.issues.map((issue) => ({
      id: issue.id,
      storeName: store.name,
      type: issue.type,
      status: issue.status,
      title: issue.title,
      detail: issue.detail,
      orderName: issue.orderName,
      productTitle: issue.productTitle,
      createdAt: issue.createdAt.toISOString(),
    })),
  );
  return { visibility: data.visibility, maps: integrationSummary().maps, issues };
}

export async function getTracking() {
  const data = await catalog();
  const now = Date.now();
  const orders = data.stores.flatMap((store) =>
    store.orders.map((order) => {
      const fulfillment = order.fulfillments[0];
      const updated = fulfillment ? fulfillment.updatedAt.getTime() : null;
      const bucket = classifyShipment(
        {
          shipmentStatus: fulfillment?.shipmentStatus ?? null,
          hasTracking: Boolean(fulfillment?.trackingNumber),
          daysSinceUpdate: updated == null ? null : (now - updated) / 86_400_000,
          deliveryAttempts: fulfillment?.deliveryAttempts ?? 0,
          awaitingPickup: order.awaitingPickup,
          fulfilled: order.fulfillmentStatus === "FULFILLED",
        },
        data.settings.tracking,
      );
      return {
        id: order.id,
        name: order.name,
        storeName: store.name,
        createdAt: order.createdAt.toISOString(),
        fulfillmentStatus: order.fulfillmentStatus,
        trackingNumber: fulfillment?.trackingNumber ?? null,
        shipmentStatus: fulfillment?.shipmentStatus ?? null,
        awaitingPickup: order.awaitingPickup,
        bucket,
      };
    }),
  );
  const cs = await getCsRundownFeed(data.stores[0]?.id);
  const archives = data.stores
    .flatMap((store) =>
      store.changes
        .filter((change) => change.source === "ads_archive" || change.title.startsWith("Archived "))
        .map((change) => ({
          id: change.id,
          storeName: store.name,
          source: change.source,
          title: change.title,
          description: change.description,
          occurredAt: change.occurredAt.toISOString(),
        })),
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 50);
  const collectionSorts = data.stores
    .flatMap((store) =>
      store.changes
        .filter((change) => change.source === "collection_sort")
        .map((change) => ({
          id: change.id,
          storeName: store.name,
          source: change.source,
          title: change.title,
          description: change.description,
          occurredAt: change.occurredAt.toISOString(),
        })),
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 50);
  return { visibility: data.visibility, settings: data.settings.tracking, orders, cs, archives, collectionSorts };
}

export async function getCogs() {
  const data = await catalog();
  const variants = data.rows.flatMap((row) =>
    row.variants.map((variant) => ({
      ...variant,
      productId: row.id,
      productTitle: row.title,
      storeName: row.storeName,
      flagged: variant.cogsPercent != null && variant.cogsPercent > data.settings.cogs.maxPercent,
    })),
  );
  const proposals = data.stores.flatMap((store) =>
    store.proposals
      .filter((proposal) => proposal.type === "price")
      .map((proposal) => ({
        id: proposal.id,
        status: proposal.status,
        productTitle: proposal.productTitle,
        currentValue: proposal.currentValue,
        proposedValue: proposal.proposedValue,
        reasoning: proposal.reasoning,
        error: proposal.error,
        variantId: proposal.variantId,
      })),
  );
  const store = data.stores[0];
  const fulfilzStatus = await getFulfilzStatus(store?.id);
  const fulfilzRows = store
    ? await prisma.fulfilzOrder.findMany({ where: { storeId: store.id } })
    : [];
  const orderCogs = store
    ? buildFulfilzOrderCogs(
        store.orders.map((order) => ({
          id: order.id,
          name: order.name,
          total: num(order.total),
          refunded: num(order.refunded),
          lines: order.lines.map((line) => ({
            title: line.title,
            sku: line.sku,
            price: num(line.price),
            quantity: line.quantity,
            refunded: num(line.refunded),
          })),
        })),
        fulfilzRows.map((row) => ({
          fulfilzOrderId: row.fulfilzOrderId,
          shopifyOrderName: row.shopifyOrderName,
          productCost: num(row.productCost),
          shippingCost: num(row.shippingCost),
          otherFees: num(row.otherFees),
          total: num(row.total),
        })),
        data.settings.cogs.maxPercent,
      )
    : [];
  return {
    visibility: data.visibility,
    maxPercent: data.settings.cogs.maxPercent,
    fulfilz: integrationSummary().fulfilz || fulfilzStatus != null,
    fulfilzStatus,
    orderCogs,
    variants,
    proposals,
  };
}

export async function getCustomOrders() {
  const data = await catalog();
  const orders = data.stores.flatMap((store) =>
    store.orders
      .filter((order) => order.cannotFulfill || order.fulfillmentStatus === "UNFULFILLED")
      .map((order) => ({
        id: order.id,
        name: order.name,
        storeName: store.name,
        createdAt: order.createdAt.toISOString(),
        total: num(order.total),
        cannotFulfill: order.cannotFulfill,
        note: order.cannotFulfillNote,
        email: order.email,
        shipTo: [order.shippingName, order.address1, order.city, order.province, order.zip].filter(Boolean).join(", "),
        lines: order.lines.map((line) => ({
          sku: line.sku,
          title: line.title,
          quantity: line.quantity,
          price: num(line.price),
        })),
      })),
  );
  return { visibility: data.visibility, orders };
}

export async function getAdmin() {
  const shell = await getShell();
  const members = await prisma.teamMember.findMany({ include: { permissions: true }, orderBy: { name: "asc" } });
  const bots = await prisma.bot.findMany({ orderBy: { name: "asc" } });
  const stores = await prisma.store.findMany({ orderBy: { name: "asc" } });
  return {
    ...shell,
    settings: await getSettings(),
    tabs: ALL_TABS,
    stores: stores.map((store) => ({
      id: store.id,
      name: store.name,
      domain: store.domain,
      myshopifyDomain: store.myshopifyDomain,
      currency: store.currency,
      country: store.country,
    })),
    members: members.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      permissions: Object.fromEntries(member.permissions.map((permission) => [permission.tabKey, permission.allowed])),
    })),
    bots: bots.map((bot) => {
      const names = botEnvNames(bot.key);
      return {
        id: bot.id,
        key: bot.key,
        name: bot.name,
        description: bot.description,
        enabled: bot.enabled,
        webhookUrl: bot.webhookUrl || env(names.url) || "",
        secretSet: Boolean(bot.secret || env(names.secret)),
        envUrl: names.url,
        envSecret: names.secret,
      };
    }),
  };
}

export async function getProductCheck() {
  const data = await catalog();
  const store = data.stores[0];
  const rules = await getRuleSettings();
  const evaluation = store ? await evaluateStore(store.id) : null;
  const proposals = store
    ? await prisma.proposal.findMany({ where: { storeId: store.id }, orderBy: { createdAt: "desc" } })
    : [];
  const ruleProposals = proposals.filter((p) => p.type === "rule");
  const lastRun = await prisma.setting.findUnique({ where: { key: "productRulesLastRun" } });
  const mapProposal = (p: (typeof proposals)[number]) => ({
    id: p.id,
    type: p.type,
    rule: p.rule,
    label: p.rule && p.rule in RULE_LABELS ? RULE_LABELS[p.rule as keyof typeof RULE_LABELS] : p.type === "title" ? "Title rename" : p.type === "zombie" ? "Zombie archive" : p.type === "price" ? "COGS price" : p.type,
    status: p.status,
    productId: p.productId,
    productTitle: p.productTitle,
    currentValue: p.currentValue,
    proposedValue: p.proposedValue,
    reasoning: p.reasoning,
    createdAt: p.createdAt.toISOString(),
    decidedAt: p.decidedAt?.toISOString() ?? null,
    appliedAt: p.appliedAt?.toISOString() ?? null,
    appliedNote: p.appliedNote,
    error: p.error,
  });
  const evaluations = (evaluation?.evaluations ?? []).filter((e) => e.status.toUpperCase() === "ACTIVE");
  return {
    visibility: data.visibility,
    rules,
    share: evaluation?.share ?? { active: 0, withCompareAt: 0, pct: null },
    lastRun: (lastRun?.value ?? null) as { at: string; trigger: string; suggestions: number } | null,
    pending: ruleProposals.filter((p) => p.status === "pending").map(mapProposal),
    approved: proposals.filter((p) => ["approved", "failed"].includes(p.status)).map(mapProposal),
    applied: proposals.filter((p) => p.status === "applied").slice(0, 20).map(mapProposal),
    protected: evaluations.filter((e) => e.profitable),
    watching: evaluations.filter((e) => !e.profitable && !e.rule),
    evaluations,
    adsStart: evaluation?.adsStart ?? null,
  };
}

export async function getZombies() {
  const data = await catalog();
  const rules = await getRuleSettings();
  const lastRun = await prisma.setting.findUnique({ where: { key: "zombieLastRun" } });
  const proposals = data.stores.flatMap((store) =>
    store.proposals
      .filter((proposal) => proposal.type === "zombie")
      .map((proposal) => ({
        id: proposal.id,
        status: proposal.status,
        productId: proposal.productId,
        productTitle: proposal.productTitle,
        reasoning: proposal.reasoning,
        error: proposal.error,
        createdAt: proposal.createdAt.toISOString(),
      })),
  );
  return {
    visibility: data.visibility,
    rules,
    lastRun: (lastRun?.value ?? null) as
      | { at: string; checked: number; found: { id: string; title: string; advertisedDays: number; spend: number }[]; created: number; maxAdvertisedDays: number }
      | null,
    proposals,
  };
}

export async function getCvr() {
  const data = await catalog();
  return {
    visibility: data.visibility,
    stores: data.stores.map((store) => ({
      id: store.id,
      name: store.name,
      days: moneyDays(store.dailyStats).map((day) => ({
        date: day.date,
        revenue: day.revenue,
        conversionRate: day.conversionRate * 100,
      })),
      changes: store.changes.map((change) => ({
        id: change.id,
        source: change.source,
        title: change.title,
        description: change.description,
        occurredAt: change.occurredAt.toISOString(),
        date: dateKey(change.occurredAt),
      })),
    })),
  };
}

export async function getResearch() {
  const data = await catalog();
  const sellers = [...data.rows].sort((a, b) => b.d30.conversionValue - a.d30.conversionValue).slice(0, 8);
  return {
    visibility: data.visibility,
    google: integrationSummary().googleAds,
    sellers: sellers.map((row) => ({
      title: row.title,
      type: row.productType,
      conversionValue: row.d30.conversionValue,
      roas: row.d30.roas,
    })),
    categories: winningCategories(
      data.rows.map((row) => ({
        category: row.productType,
        spend: row.d30.spend,
        conversionValue: row.d30.conversionValue,
      })),
      1,
    ),
    notes: data.stores.flatMap((store) =>
      store.notes.map((note) => ({
        id: note.id,
        competitor: note.competitor,
        productName: note.productName,
        observation: note.observation,
        notedAt: note.notedAt.toISOString(),
      })),
    ),
    keywords: data.keywords.map((keyword) => ({
      keyword: keyword.keyword,
      avgMonthlySearches: keyword.avgMonthlySearches,
      competition: keyword.competition,
      source: keyword.source,
    })),
    primaryStoreId: data.stores[0]?.id ?? "",
  };
}

export async function getTitles(tag?: string) {
  const data = await catalog();
  const settings = await getTitleSettings();
  const allTags = [...new Set(data.rows.flatMap((row) => row.tags))].sort((a, b) => {
    const ta = /^tag\d/i.test(a) ? 0 : 1;
    const tb = /^tag\d/i.test(b) ? 0 : 1;
    return ta - tb || a.localeCompare(b);
  });
  const proposals = data.stores.flatMap((store) => store.proposals.filter((proposal) => proposal.type === "title"));
  const rows = data.rows
    .filter((row) => (tag ? row.tags.some((t) => t.toLowerCase() === tag.toLowerCase()) : false))
    .map((row) => {
      const proposal = proposals.find((item) => item.productId === row.id && ["pending", "approved", "applied"].includes(item.status));
      const payload = (proposal?.payload ?? {}) as { options?: { title: string; keyword: string; volume: number | null; competitorCount: number; reasoning: string }[] };
      return {
        id: row.id,
        title: row.title,
        status: row.status,
        productType: row.productType,
        issues: titleIssues(row.title),
        proposal: proposal
          ? {
              id: proposal.id,
              status: proposal.status,
              currentValue: proposal.currentValue,
              proposedValue: proposal.proposedValue,
              reasoning: proposal.reasoning,
              error: proposal.error,
              options: payload.options ?? [],
            }
          : null,
      };
    });
  const [lastRun, upload, competitors] = await Promise.all([
    prisma.setting.findUnique({ where: { key: "titleRenameLastRun" } }),
    prisma.setting.findUnique({ where: { key: "keywordPlannerUpload" } }),
    prisma.setting.findUnique({ where: { key: "competitorTitles" } }),
  ]);
  const tagCounts = Object.fromEntries(allTags.map((t) => [t, data.rows.filter((row) => row.tags.includes(t)).length]));
  return {
    visibility: data.visibility,
    tag: tag ?? "",
    tags: allTags,
    tagCounts,
    rows,
    settings,
    lastRun: (lastRun?.value ?? null) as { at: string; tag: string; products: number; volumeNote: string; keywords: number; competitors: { domain: string; titles: number; error: string | null }[] } | null,
    upload: (upload?.value ?? null) as { at: string; filename: string | null; count: number } | null,
    competitors: ((competitors?.value ?? null) as { at: string; stores: { domain: string; titles: string[]; error?: string }[] } | null),
  };
}

export async function analystContext(storeId?: string) {
  const data = await catalog();
  const store = data.stores.find((item) => item.id === storeId) ?? data.stores[0];
  if (!store) {
    return {
      storeName: "LoominHaus",
      demo: data.visibility === "demo",
      revenue7: 0,
      adSpend7: 0,
      roas7: null,
      roas30: null,
      profit7: 0,
      refunds7: 0,
      zombies: [],
      highCogs: [],
      spendWithoutSales: [],
      dropping: [],
      highCpc: [],
      stuck: 0,
      pendingTitles: 0,
      pendingPrices: 0,
    };
  }
  const days = moneyDays(store.dailyStats);
  const last7 = days.slice(-7);
  const last30 = days.slice(-30);
  const revenue7 = last7.reduce((sum, day) => sum + day.revenue, 0);
  const adSpend7 = last7.reduce((sum, day) => sum + day.adSpend, 0);
  const revenue30 = last30.reduce((sum, day) => sum + day.revenue, 0);
  const adSpend30 = last30.reduce((sum, day) => sum + day.adSpend, 0);
  const rows = data.rows.filter((row) => row.storeId === store.id);
  const now = new Date();
  const check = getProductCheckRows(rows, data.settings);
  return {
    storeName: store.name,
    demo: data.visibility === "demo",
    revenue7,
    adSpend7,
    roas7: roas(revenue7, adSpend7),
    roas30: roas(revenue30, adSpend30),
    profit7: last7.reduce((sum, day) => sum + day.profit, 0),
    refunds7: last7.reduce((sum, day) => sum + day.refunds, 0),
    zombies: rows
      .filter((row) =>
        isZombie({
          status: row.status,
          publishedAt: row.publishedAt ? new Date(row.publishedAt) : null,
          spend30: row.d30.spend,
          impressions30: row.d30.impressions,
          now,
          ...data.settings.zombie,
        }),
      )
      .map((row) => row.title),
    highCogs: rows.flatMap((row) =>
      row.variants
        .filter((variant) => variant.cogsPercent != null && variant.cogsPercent > data.settings.cogs.maxPercent)
        .map((variant) => ({ title: `${row.title} / ${variant.title}`, percent: variant.cogsPercent as number })),
    ),
    spendWithoutSales: check.filter((row) => row.flags.includes("spend_without_sales")).map((row) => row.title),
    dropping: check.filter((row) => row.flags.includes("dropping_roas")).map((row) => row.title),
    highCpc: check.filter((row) => row.flags.includes("high_cpc")).map((row) => row.title),
    stuck: store.orders.filter((order) => {
      const fulfillment = order.fulfillments[0];
      return (
        classifyShipment(
          {
            shipmentStatus: fulfillment?.shipmentStatus ?? null,
            hasTracking: Boolean(fulfillment?.trackingNumber),
            daysSinceUpdate: fulfillment ? (Date.now() - fulfillment.updatedAt.getTime()) / 86_400_000 : null,
            deliveryAttempts: fulfillment?.deliveryAttempts ?? 0,
            awaitingPickup: order.awaitingPickup,
            fulfilled: order.fulfillmentStatus === "FULFILLED",
          },
          data.settings.tracking,
        ) === "stuck"
      );
    }).length,
    pendingTitles: store.proposals.filter((proposal) => proposal.type === "title" && proposal.status === "pending").length,
    pendingPrices: store.proposals.filter((proposal) => proposal.type === "price" && proposal.status === "pending").length,
  };
}

function getProductCheckRows(rows: ProductRow[], settings: AppSettings) {
  return rows.map((row) => ({
    title: row.title,
    flags: productCheckFlags(
      {
        spend30: row.d30.spend,
        conversionValue30: row.d30.conversionValue,
        clicks30: row.clicks,
        roas7: row.d7.roas,
        roas30: row.d30.roas,
        cpc30: row.cpc,
      },
      settings.productCheck,
    ),
  }));
}
