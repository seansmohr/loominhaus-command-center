import { prisma } from "@/lib/db";
import { buildDemo, noonUtc } from "@/lib/demo-data";
import { ALL_TABS } from "@/lib/tabs";
import { DEFAULT_SETTINGS } from "@/lib/settings";

const BOTS = [
  { key: "build", name: "Build", description: "Store builder. Theme, pages, and merchandising structure." },
  { key: "accounting", name: "Accounting", description: "Margin, fees, refunds, and the profit sheet." },
  { key: "ads", name: "Ads", description: "Shopping campaigns, ROAS, and CPC." },
  { key: "customer-service", name: "Customer Service", description: "Orders, addresses, refunds, and delivery issues." },
  { key: "analyst", name: "Analyst", description: "Reads the snapshots in this dashboard and answers in plain language." },
];

export async function seedDemo(options?: { force?: boolean }) {
  const existing = await prisma.store.count();
  if (existing > 0 && !options?.force) return { seeded: false as const };
  if (options?.force) {
    await prisma.store.deleteMany();
    await prisma.teamMember.deleteMany();
    await prisma.bot.deleteMany();
    await prisma.keywordVolume.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.syncRun.deleteMany();
  }

  const now = new Date();
  const demo = buildDemo(now);
  const store = await prisma.store.create({
    data: {
      slug: "loominhaus",
      name: "LoominHaus",
      domain: "loominhaus.com",
      myshopifyDomain: "ds2rih-0h.myshopify.com",
      currency: "USD",
      country: "US",
      timezone: "America/Los_Angeles",
    },
  });

  const productIds = new Map<string, { id: string; variants: Map<string, string> }>();
  for (const product of demo.products) {
    const created = await prisma.product.create({
      data: {
        storeId: store.id,
        shopifyProductId: product.shopifyProductId,
        title: product.title,
        handle: product.handle,
        status: product.status,
        productType: product.productType,
        tags: product.tags,
        publishedAt: product.publishedAt,
        adDays: product.adDays,
        variants: {
          create: product.variants.map((variant) => ({
            shopifyVariantId: variant.shopifyVariantId,
            sku: variant.sku,
            title: variant.title,
            price: variant.price,
            compareAtPrice: variant.compareAtPrice,
            inventoryQty: variant.inventoryQty,
            landedCost: variant.landedCost,
            costSource: variant.costSource,
          })),
        },
        metrics: {
          create: product.metrics.map((metric) => ({
            windowDays: metric.windowDays,
            spend: metric.metric.spend,
            conversionValue: metric.metric.cv,
            clicks: metric.metric.clicks,
            impressions: metric.metric.impr,
            refunds: metric.metric.refunds,
          })),
        },
      },
      include: { variants: true },
    });
    productIds.set(product.shopifyProductId, {
      id: created.id,
      variants: new Map(created.variants.map((variant) => [variant.shopifyVariantId, variant.id])),
    });
  }

  for (const order of demo.orders) {
    await prisma.order.create({
      data: {
        storeId: store.id,
        shopifyOrderId: order.shopifyOrderId,
        name: order.name,
        email: order.email,
        createdAt: order.createdAt,
        financialStatus: order.financialStatus,
        fulfillmentStatus: order.fulfillmentStatus,
        total: order.total,
        refunded: order.refunded,
        shippingName: order.shippingName,
        address1: order.address1,
        address2: order.address2,
        city: order.city,
        province: order.province,
        zip: order.zip,
        country: order.country,
        addressStatus: order.addressStatus,
        addressMessage: order.addressMessage,
        addressSource: order.addressSource,
        cannotFulfill: order.cannotFulfill,
        cannotFulfillNote: order.cannotFulfillNote,
        awaitingPickup: order.awaitingPickup,
        lines: { create: order.lines },
        fulfillments: order.fulfillment
          ? {
              create: [order.fulfillment],
            }
          : undefined,
      },
    });
  }

  await prisma.dailyStat.createMany({
    data: demo.daily.map((day) => ({ storeId: store.id, ...day })),
  });

  await prisma.issue.createMany({
    data: demo.issues.map((issue) => ({ storeId: store.id, status: "pending", ...issue })),
  });

  await prisma.changeLog.createMany({
    data: demo.changes.map((change) => ({
      storeId: store.id,
      source: change.source,
      title: change.title,
      description: change.description,
      occurredAt: noonUtc(now, change.daysAgo),
    })),
  });

  for (const proposal of demo.priceProposals) {
    const ids = productIds.get(proposal.product.shopifyProductId);
    if (!ids) continue;
    await prisma.proposal.create({
      data: {
        storeId: store.id,
        type: "price",
        productId: ids.id,
        variantId: ids.variants.get(proposal.variant.shopifyVariantId),
        shopifyProductId: proposal.product.shopifyProductId,
        shopifyVariantId: proposal.variant.shopifyVariantId,
        productTitle: `${proposal.product.title} / ${proposal.variant.title}`,
        currentValue: proposal.currentValue,
        proposedValue: proposal.proposedValue,
        reasoning: proposal.reasoning,
      },
    });
  }
  for (const proposal of [...demo.titleProposals, ...demo.zombieProposals]) {
    const ids = productIds.get(proposal.product.shopifyProductId);
    if (!ids) continue;
    await prisma.proposal.create({
      data: {
        storeId: store.id,
        type: proposal.type,
        productId: ids.id,
        shopifyProductId: proposal.product.shopifyProductId,
        productTitle: proposal.product.title,
        currentValue: proposal.currentValue,
        proposedValue: proposal.proposedValue,
        reasoning: proposal.reasoning,
      },
    });
  }

  await prisma.keywordVolume.createMany({
    data: demo.keywords.map((keyword) => ({
      keyword: keyword.keyword,
      avgMonthlySearches: keyword.avgMonthlySearches,
      competition: keyword.competition,
      source: keyword.source,
    })),
  });
  await prisma.competitorNote.createMany({
    data: demo.notes.map((note) => ({ storeId: store.id, ...note })),
  });

  const owner = await prisma.teamMember.create({
    data: { name: "Sean", email: "sean@loominhaus.com", role: "owner" },
  });
  await prisma.permission.createMany({
    data: ALL_TABS.map((tab) => ({ memberId: owner.id, tabKey: tab.key, allowed: true })),
  });
  const contractor = await prisma.teamMember.create({
    data: { name: "Mira Chen", email: "mira@loominhaus.com", role: "member" },
  });
  const allowed = new Set(["ads", "ad-performance", "product-check", "research"]);
  await prisma.permission.createMany({
    data: ALL_TABS.map((tab) => ({
      memberId: contractor.id,
      tabKey: tab.key,
      allowed: allowed.has(tab.key),
    })),
  });

  for (const bot of BOTS) {
    await prisma.bot.create({ data: { ...bot, enabled: true } });
  }

  await prisma.setting.create({ data: { key: "dataOrigin", value: "demo" } });
  await prisma.setting.create({ data: { key: "thresholds", value: DEFAULT_SETTINGS } });
  await prisma.setting.create({
    data: { key: "googleAdsQuota", value: { date: now.toISOString().slice(0, 10), operations: 0 } },
  });
  await prisma.syncRun.create({
    data: {
      storeId: store.id,
      source: "demo",
      status: "success",
      message: "Seeded demo snapshots. No live Shopify or Google Ads call was made.",
      startedAt: now,
      finishedAt: now,
    },
  });

  return { seeded: true as const, storeId: store.id };
}
