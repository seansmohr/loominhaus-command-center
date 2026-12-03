import { round2 } from "@/lib/calculations";
import { suggestPrice } from "@/lib/calculations";
import { suggestTitle } from "@/lib/titles";

export type Metric = {
  spend: number;
  cv: number;
  clicks: number;
  impr: number;
  refunds: number;
};

export type DemoProduct = {
  shopifyProductId: string;
  title: string;
  handle: string;
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  productType: string;
  tags: string[];
  publishedAt: Date | null;
  adDays: number;
  variants: {
    shopifyVariantId: string;
    sku: string;
    title: string;
    price: number;
    compareAtPrice: number | null;
    inventoryQty: number;
    landedCost: number | null;
    costSource: "fulfilz" | "manual" | "csv" | null;
  }[];
  metrics: { windowDays: 7 | 14 | 30; metric: Metric }[];
};

const KEYWORDS = [
  { keyword: "black pendant light", avgMonthlySearches: 9000, competition: "HIGH" },
  { keyword: "kitchen island pendant", avgMonthlySearches: 8100, competition: "HIGH" },
  { keyword: "dining room chandelier", avgMonthlySearches: 6600, competition: "MEDIUM" },
  { keyword: "brass pendant light", avgMonthlySearches: 5400, competition: "MEDIUM" },
  { keyword: "bedside sconce", avgMonthlySearches: 4400, competition: "MEDIUM" },
  { keyword: "sputnik chandelier", avgMonthlySearches: 3600, competition: "MEDIUM" },
  { keyword: "outdoor wall lantern", avgMonthlySearches: 3200, competition: "MEDIUM" },
  { keyword: "semi flush mount kitchen", avgMonthlySearches: 2700, competition: "LOW" },
  { keyword: "glass globe pendant", avgMonthlySearches: 2400, competition: "MEDIUM" },
  { keyword: "brass floor lamp", avgMonthlySearches: 2100, competition: "LOW" },
  { keyword: "alabaster wall sconce", avgMonthlySearches: 1900, competition: "LOW" },
  { keyword: "marble sconce", avgMonthlySearches: 1300, competition: "LOW" },
  { keyword: "rattan pendant", avgMonthlySearches: 880, competition: "LOW" },
  { keyword: "two tone pendant", avgMonthlySearches: 720, competition: "LOW" },
];

type Spec = {
  id: number;
  title: string;
  type: string;
  tags: string[];
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
  age: number | null;
  adDays: number;
  price: number;
  landed: number | null;
  source: "fulfilz" | "manual" | "csv" | null;
  finishes: string[];
  m30: Metric;
  m7?: Metric;
  m14?: Metric;
};

function m(spend: number, cv: number, clicks: number, impr: number, refunds = 0): Metric {
  return { spend, cv, clicks, impr, refunds };
}

function scale(base: Metric, spendFactor: number, roasFactor = 1): Metric {
  const spend = round2(base.spend * spendFactor);
  const roas = base.spend > 0 ? base.cv / base.spend : 0;
  return {
    spend,
    cv: round2(spend * roas * roasFactor),
    clicks: Math.round(base.clicks * spendFactor),
    impr: Math.round(base.impr * spendFactor),
    refunds: round2(base.refunds * spendFactor),
  };
}

const SPECS: Spec[] = [
  { id: 1001, title: "Solene Two-Tone Pendant for Dining with Glass Shade", type: "Pendant", tags: ["pendant", "bestseller", "dining"], age: 80, adDays: 30, price: 143.99, landed: 38, source: "fulfilz", finishes: ["Brass", "Black"], m30: m(640, 2880, 520, 18000, 143.99), m7: scale(m(640, 2880, 520, 18000, 143.99), 0.26, 1.15) },
  { id: 1002, title: "Ariane Nordic Pendant for Kitchens with Slim Rod", type: "Pendant", tags: ["pendant", "kitchen"], age: 70, adDays: 28, price: 142.99, landed: 36, source: "fulfilz", finishes: ["Brass", "Nickel"], m30: m(410, 1517, 380, 14000) },
  { id: 1003, title: "Helene Cage Pendant for Dining with Fabric Shade", type: "Pendant", tags: ["pendant", "dining"], age: 60, adDays: 26, price: 234.99, landed: 96, source: "fulfilz", finishes: ["Aged Brass"], m30: m(300, 900, 280, 9000) },
  { id: 1004, title: "Severine Tiered Semi-Flush for Kitchens with Hammered Glass", type: "Semi-Flush", tags: ["semi-flush", "kitchen"], age: 55, adDays: 24, price: 237.99, landed: 70, source: "csv", finishes: ["Bronze"], m30: m(220, 704, 190, 7000) },
  { id: 1005, title: "Marcelle Lantern Semi-Flush for Entries with Candle Sockets", type: "Semi-Flush", tags: ["semi-flush", "entry"], age: 50, adDays: 22, price: 189.99, landed: 55, source: "csv", finishes: ["Black", "Brass"], m30: m(180, 486, 160, 6400) },
  { id: 1006, title: "Coralie Sputnik Chandelier for Foyers with Opal Globes", type: "Chandelier", tags: ["chandelier", "foyer"], age: 90, adDays: 30, price: 428, landed: 120, source: "fulfilz", finishes: ["Brass"], m30: m(260, 1118, 140, 6000) },
  { id: 1007, title: "Amelie Alabaster Lamp for Bedsides with Built-In Battery", type: "Table Lamp", tags: ["table-lamp", "bedside"], age: 40, adDays: 18, price: 168, landed: 48, source: "manual", finishes: ["Alabaster"], m30: m(150, 420, 140, 5200) },
  { id: 1008, title: "Simone Marble Sconce for Bedsides with Opaline Globes", type: "Sconce", tags: ["sconce", "bedside", "marble"], age: 64, adDays: 27, price: 156, landed: 44, source: "fulfilz", finishes: ["Marble", "Brass"], m30: m(190, 665, 170, 6100) },
  { id: 1009, title: "Giselle Gilded Sconce for Hallways with Fabric Shades", type: "Sconce", tags: ["sconce", "hallway"], age: 48, adDays: 20, price: 201.99, landed: 58, source: "fulfilz", finishes: ["Gilded"], m30: m(140, 364, 110, 4800) },
  { id: 1010, title: "Lucienne Glass Pendant for Kitchen Islands with LED", type: "Pendant", tags: ["pendant", "kitchen", "island"], age: 36, adDays: 21, price: 176, landed: 49, source: "fulfilz", finishes: ["Clear", "Smoke"], m30: m(210, 735, 180, 7600) },
  { id: 1011, title: "Liliane 12-Light Chandelier for Dining with Opal Globes", type: "Chandelier", tags: ["chandelier", "dining"], age: 100, adDays: 30, price: 512, landed: 188, source: "fulfilz", finishes: ["Brass"], m30: m(180, 720, 90, 4100) },
  { id: 1012, title: "Paloma Hand-Blown Pendant for Kitchens with Integrated LED", type: "Pendant", tags: ["pendant", "kitchen"], age: 33, adDays: 16, price: 268, landed: 74, source: "manual", finishes: ["Amber"], m30: m(160, 480, 120, 5000) },
  { id: 1013, title: "Odette Brass Floor Lamp for Living Rooms with Linen Shade", type: "Floor Lamp", tags: ["floor-lamp", "living"], age: 44, adDays: 19, price: 349, landed: 98, source: "csv", finishes: ["Brass"], m30: m(210, 420, 70, 3500) },
  { id: 1014, title: "Colette Alabaster Flush Mount for Halls", type: "Flush Mount", tags: ["flush", "new"], age: 45, adDays: 0, price: 128, landed: 34, source: "manual", finishes: ["Alabaster"], m30: m(0, 0, 0, 0) },
  { id: 1015, title: "Margot Rattan Pendant for Breakfast Nooks", type: "Pendant", tags: ["pendant", "rattan"], age: 38, adDays: 9, price: 154, landed: 42, source: "fulfilz", finishes: ["Natural"], m30: m(92, 0, 80, 4200) },
  { id: 1016, title: "Elise Outdoor Lantern for Entries with Seeded Glass", type: "Outdoor", tags: ["outdoor", "lantern"], age: 72, adDays: 30, price: 119, landed: 32, source: "fulfilz", finishes: ["Black", "Bronze"], m30: m(240, 768, 200, 8000), m14: m(120, 216, 100, 3600), m7: m(70, 84, 60, 1800) },
  { id: 1017, title: "Noemie Linen Drum Sconce for Bedrooms", type: "Sconce", tags: ["sconce", "new"], age: 35, adDays: 0, price: 98, landed: 28, source: "manual", finishes: ["Linen"], m30: m(0, 0, 0, 0) },
  { id: 1018, title: "Vivienne Crystal Mini Chandelier for Dining", type: "Chandelier", tags: ["chandelier"], age: 58, adDays: 14, price: 389, landed: 168, source: "fulfilz", finishes: ["Crystal"], m30: m(90, 155, 80, 3000) },
  { id: 1019, title: "Josephine Pleated Shade Table Lamp", type: "Table Lamp", tags: ["table-lamp"], age: 42, adDays: 11, price: 142, landed: 64, source: "csv", finishes: ["Cream"], m30: m(40, 80, 50, 2100) },
  { id: 1020, title: "Clotilde Seeded Glass Flush Mount", type: "Flush Mount", tags: ["flush"], age: 28, adDays: 0, price: 132, landed: 36, source: "manual", finishes: ["Seeded"], m30: m(0, 0, 0, 0) },
  { id: 1021, title: "Adele Blackened Steel Island Light", type: "Pendant", tags: ["pendant", "island", "bestseller"], age: 66, adDays: 30, price: 274, landed: 78, source: "fulfilz", finishes: ["Blackened Steel"], m30: m(310, 1240, 240, 9000), m7: scale(m(310, 1240, 240, 9000), 0.24, 1.08) },
  { id: 1022, title: "Camille Milk Glass Globe Pendant", type: "Pendant", tags: ["pendant", "glass"], age: 30, adDays: 12, price: 86, landed: 22, source: "fulfilz", finishes: ["Milk Glass"], m30: m(110, 132, 150, 6400) },
  { id: 1023, title: "Bernadette Arch Mirror Sconce", type: "Sconce", tags: ["sconce", "draft"], status: "DRAFT", age: null, adDays: 0, price: 188, landed: 52, source: "manual", finishes: ["Brass"], m30: m(0, 0, 0, 0) },
  { id: 1024, title: "Ines Travertine Table Lamp", type: "Table Lamp", tags: ["table-lamp", "archived"], status: "ARCHIVED", age: 120, adDays: 0, price: 210, landed: 60, source: "manual", finishes: ["Travertine"], m30: m(0, 0, 0, 0) },
];

function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function noonUtc(now: Date, daysAgo: number): Date {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0));
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date;
}

export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildProducts(now: Date): DemoProduct[] {
  return SPECS.map((spec) => {
    const status = spec.status ?? "ACTIVE";
    const m14 = spec.m14 ?? scale(spec.m30, spec.m30.spend === 0 ? 0 : 0.5, 1);
    const m7 = spec.m7 ?? scale(spec.m30, spec.m30.spend === 0 ? 0 : 0.25, 1);
    const code = spec.title.split(" ")[0].slice(0, 4).toUpperCase();
    return {
      shopifyProductId: String(spec.id),
      title: spec.title,
      handle: slug(spec.title),
      status,
      productType: spec.type,
      tags: spec.tags,
      publishedAt: spec.age == null ? null : noonUtc(now, spec.age),
      adDays: spec.adDays,
      variants: spec.finishes.map((finish, index) => ({
        shopifyVariantId: String(spec.id * 10 + index + 1),
        sku: `${code}-${finish.slice(0, 3).toUpperCase()}`,
        title: finish,
        price: index === 0 ? spec.price : round2(spec.price * 1.06),
        compareAtPrice: index === 0 ? round2(spec.price * 1.4) : null,
        inventoryQty: status === "ACTIVE" ? 12 - index * 3 : 0,
        landedCost: spec.landed == null ? null : round2(spec.landed * (index === 0 ? 1 : 1.04)),
        costSource: spec.source,
      })),
      metrics: [
        { windowDays: 30 as const, metric: spec.m30 },
        { windowDays: 14 as const, metric: m14 },
        { windowDays: 7 as const, metric: m7 },
      ],
    };
  });
}

export type DemoOrder = {
  shopifyOrderId: string;
  name: string;
  email: string;
  createdAt: Date;
  financialStatus: string;
  fulfillmentStatus: string;
  total: number;
  refunded: number;
  shippingName: string;
  address1: string;
  address2: string;
  city: string;
  province: string;
  zip: string;
  country: string;
  addressStatus: string;
  addressMessage: string;
  addressSource: string;
  cannotFulfill: boolean;
  cannotFulfillNote: string;
  awaitingPickup: boolean;
  lines: { sku: string; title: string; quantity: number; price: number; cogs: number }[];
  fulfillment: {
    status: string;
    trackingNumber: string | null;
    trackingCompany: string | null;
    shipmentStatus: string | null;
    deliveryAttempts: number;
    updatedAt: Date;
    createdAt: Date;
  } | null;
};

function lineFor(product: DemoProduct, quantity = 1) {
  const variant = product.variants[0];
  return {
    sku: variant.sku,
    title: `${product.title} / ${variant.title}`,
    quantity,
    price: variant.price,
    cogs: variant.landedCost ?? 0,
  };
}

export function buildDemo(now = new Date()) {
  const products = buildProducts(now);
  const bySku = new Map(products.flatMap((product) => product.variants.map((variant) => [variant.sku, product] as const)));
  const active = products.filter((product) => product.status === "ACTIVE" && product.metrics[0].metric.spend > 0);
  const orders: DemoOrder[] = [];
  let sequence = 4800;

  for (let daysAgo = 29; daysAgo >= 0; daysAgo -= 1) {
    const count = daysAgo <= 10 ? 3 : 2;
    for (let index = 0; index < count; index += 1) {
      const product = active[(daysAgo * 3 + index) % active.length];
      const line = lineFor(product);
      const createdAt = noonUtc(now, daysAgo);
      const delivered = daysAgo > 6;
      sequence += 1;
      orders.push({
        shopifyOrderId: String(sequence),
        name: `#${sequence}`,
        email: `order${sequence}@customers.loominhaus.com`,
        createdAt,
        financialStatus: "PAID",
        fulfillmentStatus: delivered ? "FULFILLED" : "FULFILLED",
        total: line.price,
        refunded: 0,
        shippingName: "Avery Chen",
        address1: `${100 + (sequence % 80)} Ocean Ave`,
        address2: "",
        city: "Santa Monica",
        province: "CA",
        zip: "90405",
        country: "US",
        addressStatus: "valid",
        addressMessage: "Seeded as a confirmed US address.",
        addressSource: "demo",
        cannotFulfill: false,
        cannotFulfillNote: "",
        awaitingPickup: false,
        lines: [line],
        fulfillment: {
          status: "SUCCESS",
          trackingNumber: `1Z${sequence}LH`,
          trackingCompany: "UPS",
          shipmentStatus: delivered ? "delivered" : "in_transit",
          deliveryAttempts: 0,
          createdAt,
          updatedAt: delivered ? noonUtc(now, Math.max(daysAgo - 4, 0)) : noonUtc(now, 1),
        },
      });
    }
  }

  const solene = products.find((product) => product.shopifyProductId === "1001") as DemoProduct;
  const margot = products.find((product) => product.shopifyProductId === "1015") as DemoProduct;
  const elise = products.find((product) => product.shopifyProductId === "1016") as DemoProduct;
  const helene = products.find((product) => product.shopifyProductId === "1003") as DemoProduct;

  const specials: DemoOrder[] = [
    {
      ...baseSpecial(now, 5101, 8, solene),
      fulfillment: ship(now, 8, "in_transit", `1Z5101LH`, 0),
    },
    {
      ...baseSpecial(now, 5102, 2, elise),
      fulfillmentStatus: "FULFILLED",
      awaitingPickup: false,
      fulfillment: ship(now, 1, "ready_for_pickup", `1Z5102LH`, 0),
    },
    {
      ...baseSpecial(now, 5103, 4, helene),
      fulfillment: ship(now, 3, "exception", `1Z5103LH`, 0),
    },
    {
      ...baseSpecial(now, 5104, 16, solene),
      fulfillment: ship(now, 16, "in_transit", `1Z5104LH`, 0),
    },
    {
      ...baseSpecial(now, 5105, 3, elise),
      fulfillment: ship(now, 1, "attempted_delivery", `1Z5105LH`, 2),
    },
    {
      ...baseSpecial(now, 5106, 5, margot),
      fulfillment: { ...ship(now, 5, "label_printed", null, 0), trackingNumber: null, trackingCompany: null },
    },
    {
      ...baseSpecial(now, 5107, 1, helene),
      fulfillmentStatus: "UNFULFILLED",
      cannotFulfill: true,
      cannotFulfillNote: "Fulfilz reported the cage shade out of stock.",
      fulfillment: null,
    },
    {
      ...baseSpecial(now, 5108, 2, solene),
      financialStatus: "REFUNDED",
      refunded: solene.variants[0].price,
      total: solene.variants[0].price,
      address1: "Unknown road",
      city: "",
      zip: "",
      addressStatus: "invalid",
      addressMessage: "ZIP code is missing.",
      fulfillmentStatus: "UNFULFILLED",
      fulfillment: null,
    },
    {
      ...baseSpecial(now, 5109, 4, elise),
      zip: "999",
      addressStatus: "suspect",
      addressMessage: "ZIP code is not a 5-digit US code.",
    },
    {
      ...baseSpecial(now, 5110, 3, helene),
      fulfillmentStatus: "UNFULFILLED",
      cannotFulfill: true,
      cannotFulfillNote: "Supplier cannot ship the fabric shade in the ordered finish.",
      fulfillment: null,
    },
    {
      ...baseSpecial(now, 5111, 1, margot),
      fulfillmentStatus: "UNFULFILLED",
      awaitingPickup: true,
      cannotFulfillNote: "",
      fulfillment: null,
    },
    {
      ...baseSpecial(now, 5112, 7, solene),
      financialStatus: "PARTIALLY_REFUNDED",
      refunded: 40,
    },
  ];
  orders.push(...specials);
  void bySku;

  const spendWeights = Array.from({ length: 30 }, (_, index) => 0.75 + (index / 29) * 0.5);
  const weightSum = spendWeights.reduce((sum, weight) => sum + weight, 0);
  const totalSpend = round2(products.reduce((sum, product) => sum + product.metrics[0].metric.spend, 0));
  const dailySpend = spendWeights.map((weight) => round2((totalSpend * weight) / weightSum));
  const spendDrift = round2(totalSpend - dailySpend.reduce((sum, value) => sum + value, 0));
  dailySpend[29] = round2(dailySpend[29] + spendDrift);

  const ordersByDay = new Map<string, DemoOrder[]>();
  for (const order of orders) {
    const key = dayKey(order.createdAt);
    ordersByDay.set(key, [...(ordersByDay.get(key) ?? []), order]);
  }

  const daily = Array.from({ length: 30 }, (_, index) => {
    const daysAgo = 29 - index;
    const date = noonUtc(now, daysAgo);
    const key = dayKey(date);
    const dayOrders = ordersByDay.get(key) ?? [];
    const revenue = round2(dayOrders.reduce((sum, order) => sum + order.total, 0));
    const refunds = round2(dayOrders.reduce((sum, order) => sum + order.refunded, 0));
    const cogs = round2(
      dayOrders.reduce(
        (sum, order) => sum + order.lines.reduce((lineSum, line) => lineSum + line.cogs * line.quantity, 0),
        0,
      ),
    );
    const fees = round2(revenue * 0.029 + dayOrders.length * 0.3);
    const sessions = 640 + (index % 5) * 35 + (daysAgo <= 10 ? 40 : 0);
    const conversionRate = sessions > 0 ? dayOrders.length / sessions : 0;
    return {
      date,
      revenue,
      orders: dayOrders.length,
      refunds,
      adSpend: dailySpend[index],
      cogs,
      fees,
      sessions,
      conversionRate,
      platformConversionValue: round2(dailySpend[index] * (daysAgo <= 10 ? 3.4 : 2.6)),
    };
  });

  const keywords = KEYWORDS.map((keyword) => ({ ...keyword, source: "demo" as const }));
  const priceProposals = products.flatMap((product) =>
    product.variants.flatMap((variant) => {
      if (variant.landedCost == null || variant.price <= 0) return [];
      const percent = (variant.landedCost / variant.price) * 100;
      if (percent <= 35) return [];
      const suggested = suggestPrice(variant.landedCost, 35);
      if (suggested == null) return [];
      return [
        {
          type: "price" as const,
          product,
          variant,
          currentValue: variant.price.toFixed(2),
          proposedValue: suggested.toFixed(2),
          reasoning: `Landed cost ${variant.landedCost.toFixed(2)} is ${percent.toFixed(1)}% of ${variant.price.toFixed(2)}. A ${suggested.toFixed(2)} price brings COGS to 35% or under.`,
        },
      ];
    }),
  );

  const titleProposals = products
    .filter((product) => product.status === "ACTIVE")
    .map((product) => {
      const suggestion = suggestTitle({
        currentTitle: product.title,
        productType: product.productType,
        tags: product.tags,
        keywords,
      });
      return { product, suggestion };
    })
    .filter((row) => row.suggestion.changed)
    .slice(0, 6)
    .map((row) => ({
      type: "title" as const,
      product: row.product,
      currentValue: row.product.title,
      proposedValue: row.suggestion.title,
      reasoning: row.suggestion.reasoning.join(" "),
    }));

  const zombies = products.filter((product) =>
    ["1014", "1017", "1020"].includes(product.shopifyProductId),
  );
  const zombieProposals = zombies.slice(0, 2).map((product) => ({
    type: "zombie" as const,
    product,
    currentValue: "ACTIVE",
    proposedValue: "ARCHIVED",
    reasoning: "Live long enough with no ad spend and no impressions. Archive only after approval.",
  }));

  return {
    products,
    orders,
    daily,
    keywords,
    priceProposals,
    titleProposals,
    zombieProposals,
    changes: [
      {
        daysAgo: 18,
        source: "manual",
        title: "Solene lifestyle creative went live",
        description: "Replaced the packshot on the Shopping campaign with the dining-room lifestyle crop.",
      },
      {
        daysAgo: 10,
        source: "manual",
        title: "Shopping creative refresh for Solene and Adele",
        description: "New primary images. Conversion rate on the store steps up in the days after this note.",
      },
      {
        daysAgo: 6,
        source: "manual",
        title: "Paused Margot Rattan ads",
        description: "Spend was accumulating with no conversion value. The product is still live.",
      },
      {
        daysAgo: 2,
        source: "shopify_webhook",
        title: "Size chart copy updated on pendants",
        description: "Shopify products/update webhook: drop-length note added to the pendant template.",
      },
    ],
    issues: [
      { type: "refund", title: "Full refund on #5108", detail: "Address could not be delivered. Refund issued.", orderName: "#5108" },
      { type: "refund", title: "Partial refund on #5112", detail: "Shade arrived scuffed. $40 refunded, fixture kept.", orderName: "#5112" },
      { type: "address", title: "Missing ZIP on #5108", detail: "Street is incomplete and the ZIP is blank.", orderName: "#5108" },
      { type: "address", title: "Short ZIP on #5109", detail: "ZIP 999 is not a deliverable US code.", orderName: "#5109" },
      { type: "quality_check", title: "Helene cage alignment", detail: "Two recent cages arrived with a twisted frame. Hold the next batch for a photo check.", productTitle: "Helene Cage Pendant" },
      { type: "quality_check", title: "Coralie globe seating", detail: "One opal globe was loose in the cup. Confirm the gasket before the next release.", productTitle: "Coralie Sputnik Chandelier" },
      { type: "quality_check", title: "Paloma LED driver", detail: "Driver buzz reported on a 2700K unit. Ask Fulfilz for the driver lot.", productTitle: "Paloma Hand-Blown Pendant" },
      { type: "size_chart", title: "Pendant drop lengths", detail: "Collection page still lacks a drop-length diagram for island pendants.", productTitle: "Pendants" },
      { type: "size_chart", title: "Sconce projection", detail: "Simone and Giselle need a projection diagram before the next ads push.", productTitle: "Sconces" },
    ],
    notes: [
      { competitor: "Lumens", productName: "Alabaster sconce trio", observation: "Added three alabaster sconces under $200 in the last catalog drop." },
      { competitor: "Article", productName: "Travertine lamp", observation: "Travertine table lamp showed up in their spring edit. Close to the archived Ines form." },
      { competitor: "Rejuvenation", productName: "Brass island pendants", observation: "Expanded the brass island pendant run with a slim-rod version near Ariane's price." },
    ],
  };
}

function baseSpecial(now: Date, id: number, daysAgo: number, product: DemoProduct): DemoOrder {
  const line = {
    sku: product.variants[0].sku,
    title: product.title,
    quantity: 1,
    price: product.variants[0].price,
    cogs: product.variants[0].landedCost ?? 0,
  };
  return {
    shopifyOrderId: String(id),
    name: `#${id}`,
    email: `care+${id}@loominhaus.com`,
    createdAt: noonUtc(now, daysAgo),
    financialStatus: "PAID",
    fulfillmentStatus: "FULFILLED",
    total: line.price,
    refunded: 0,
    shippingName: "Jordan Hale",
    address1: "2928 4th Street",
    address2: "Apt 2",
    city: "Santa Monica",
    province: "CA",
    zip: "90405",
    country: "US",
    addressStatus: "valid",
    addressMessage: "Seeded as a confirmed US address.",
    addressSource: "demo",
    cannotFulfill: false,
    cannotFulfillNote: "",
    awaitingPickup: false,
    lines: [line],
    fulfillment: null,
  };
}

function ship(
  now: Date,
  updatedDaysAgo: number,
  status: string,
  tracking: string | null,
  attempts: number,
): NonNullable<DemoOrder["fulfillment"]> {
  return {
    status: "SUCCESS",
    trackingNumber: tracking,
    trackingCompany: tracking ? "UPS" : null,
    shipmentStatus: status,
    deliveryAttempts: attempts,
    createdAt: noonUtc(now, updatedDaysAgo + 1),
    updatedAt: noonUtc(now, updatedDaysAgo),
  };
}

export const DEMO_KEYWORDS = KEYWORDS;
