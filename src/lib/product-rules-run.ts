import { prisma } from "@/lib/db";
import { num } from "@/lib/format";
import { lineNetRevenue } from "@/lib/net-revenue";
import { inclusiveDays, storeToday } from "@/lib/google-ads-core";
import {
  RULE_LABELS,
  compareAtShare,
  evaluateProduct,
  isZombieProduct,
  type RuleEvaluation,
  type RuleInput,
} from "@/lib/product-rules";
import { mergeRules, mergeTitleSettings, type RuleSettings, type TitleSettings } from "@/lib/rule-settings";

export async function getRuleSettings(): Promise<RuleSettings> {
  const row = await prisma.setting.findUnique({ where: { key: "productRules" } });
  return mergeRules(row?.value);
}

export async function getTitleSettings(): Promise<TitleSettings> {
  const row = await prisma.setting.findUnique({ where: { key: "titleRename" } });
  return mergeTitleSettings(row?.value);
}

export type LifetimeStats = { sales: number; units: number; netRevenue: number; cogs: number; revenue: number };

/** Lifetime Shopify sales per product, matched by variant SKU. A sale is an order with a paid, non-refunded line. */
export function lifetimeSalesByProduct(
  products: { id: string; variants: { sku: string }[] }[],
  orders: { isTest?: boolean; financialStatus?: string; lines: { sku: string; price: unknown; quantity: number; refunded?: unknown; cogs?: unknown }[] }[],
): Map<string, LifetimeStats> {
  const skuToProduct = new Map<string, string>();
  for (const product of products) {
    for (const variant of product.variants) {
      const sku = variant.sku?.trim().toLowerCase();
      if (sku) skuToProduct.set(sku, product.id);
    }
  }
  const map = new Map<string, LifetimeStats>();
  for (const order of orders) {
    if (order.isTest || order.financialStatus?.toUpperCase() === "VOIDED") continue;
    const counted = new Set<string>();
    for (const line of order.lines) {
      const productId = skuToProduct.get(line.sku.trim().toLowerCase());
      if (!productId) continue;
      const net = lineNetRevenue({ price: num(line.price), quantity: line.quantity, refunded: num(line.refunded) });
      const current = map.get(productId) ?? { sales: 0, units: 0, netRevenue: 0, cogs: 0, revenue: 0 };
      current.revenue += num(line.price) * line.quantity;
      current.cogs += num(line.cogs) * line.quantity;
      if (net > 0) {
        current.netRevenue += net;
        current.units += line.quantity;
        if (!counted.has(productId)) {
          current.sales += 1;
          counted.add(productId);
        }
      }
      map.set(productId, current);
    }
  }
  return map;
}

export async function loadRuleInputs(storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  const products = await prisma.product.findMany({
    where: { storeId },
    include: { variants: true, metrics: true },
    orderBy: { title: "asc" },
  });
  const orders = await prisma.order.findMany({ where: { storeId }, include: { lines: true } });
  const sales = lifetimeSalesByProduct(products, orders);
  const firstSpend = await prisma.dailyStat.findFirst({
    where: { storeId, adSpend: { gt: 0 } },
    orderBy: { date: "asc" },
  });
  const timeZone = store?.timezone || "America/Los_Angeles";
  const today = storeToday(timeZone);
  const adsStart = firstSpend ? firstSpend.date.toISOString().slice(0, 10) : null;
  const inputs = products.map((product) => {
    const life = product.metrics.find((m) => m.windowDays === 0) ?? product.metrics.find((m) => m.windowDays === 30);
    const s = sales.get(product.id) ?? { sales: 0, units: 0, netRevenue: 0, cogs: 0, revenue: 0 };
    const published = product.publishedAt ? storeToday(timeZone, product.publishedAt) : null;
    const startCandidates = [published, adsStart].filter((v): v is string => Boolean(v)).sort();
    const advertisedFrom = startCandidates.length ? startCandidates[startCandidates.length - 1] : null;
    const advertisedDays = Math.max(product.adDays, advertisedFrom && adsStart ? inclusiveDays(advertisedFrom, today) : 0);
    const input: RuleInput = {
      id: product.id,
      title: product.title,
      status: product.status,
      variants: product.variants.map((v) => ({
        id: v.id,
        shopifyVariantId: v.shopifyVariantId,
        title: v.title,
        price: num(v.price),
        compareAtPrice: v.compareAtPrice == null ? null : num(v.compareAtPrice),
        landedCost: v.landedCost == null ? null : num(v.landedCost),
      })),
      spend: num(life?.spend),
      clicks: life?.clicks ?? 0,
      impressions: life?.impressions ?? 0,
      sales: s.sales,
      units: s.units,
      netRevenue: Math.round(s.netRevenue * 100) / 100,
      cogs: Math.round(s.cogs * 100) / 100,
    };
    return { product, input, advertisedDays, lifetimeFromMetric: life?.windowDays === 0 };
  });
  return { inputs, today, adsStart };
}

export async function evaluateStore(storeId: string) {
  const rules = await getRuleSettings();
  const { inputs, today, adsStart } = await loadRuleInputs(storeId);
  const evaluations = inputs.map((row) => ({ ...evaluateProduct(row.input, rules), advertisedDays: row.advertisedDays }));
  const share = compareAtShare(inputs.map((row) => ({ status: row.input.status, variants: row.input.variants })));
  return { rules, inputs, evaluations, share, today, adsStart };
}

function ruleReasoning(evaluation: RuleEvaluation, capWarning: string | null): string {
  const extra = capWarning && evaluation.rule?.startsWith("compare_at") ? ` ${capWarning}` : "";
  return `${evaluation.reasoning}${extra}`.trim();
}

export async function runProductRules(storeId: string, trigger: "cron" | "manual") {
  const { evaluations, share, rules, inputs } = await evaluateStore(storeId);
  const capWarning =
    share.pct != null && share.pct > rules.capMaxPct
      ? `Careful: ${share.pct.toFixed(0)}% of active products already have a compare-at (target ${rules.capMinPct}-${rules.capMaxPct}%).`
      : null;
  const byId = new Map(inputs.map((row) => [row.product.id, row.product]));
  const existing = await prisma.proposal.findMany({ where: { storeId, type: "rule" } });
  const weekAgo = Date.now() - 7 * 86_400_000;
  let created = 0;
  let updated = 0;
  let expired = 0;
  for (const evaluation of evaluations) {
    const product = byId.get(evaluation.id)!;
    const mine = existing.filter((p) => p.productId === evaluation.id);
    for (const stale of mine.filter((p) => p.status === "pending" && p.rule !== evaluation.rule)) {
      await prisma.proposal.update({
        where: { id: stale.id },
        data: { status: "expired", decidedAt: new Date(), decidedBy: "rules", error: null },
      });
      expired += 1;
    }
    if (!evaluation.rule) continue;
    const same = mine.filter((p) => p.rule === evaluation.rule);
    if (same.some((p) => p.status === "approved" || p.status === "applied")) continue;
    if (same.some((p) => p.status === "rejected" && (p.decidedAt?.getTime() ?? 0) > weekAgo)) continue;
    const data = {
      productTitle: product.title,
      currentValue: evaluation.current ?? product.status,
      proposedValue: evaluation.proposed ?? RULE_LABELS[evaluation.rule],
      reasoning: ruleReasoning(evaluation, capWarning),
      payload: {
        label: RULE_LABELS[evaluation.rule],
        sellingPrice: evaluation.sellingPrice,
        spendPct: evaluation.spendPct,
        roas: evaluation.roas,
        breakEvenRoas: evaluation.breakEvenRoas,
        spend: evaluation.spend,
        clicks: evaluation.clicks,
        sales: evaluation.sales,
        compareAt: evaluation.compareAt,
        needsAdsyCheck: true,
      },
    };
    const pending = same.find((p) => p.status === "pending");
    if (pending) {
      await prisma.proposal.update({ where: { id: pending.id }, data });
      updated += 1;
    } else {
      await prisma.proposal.create({
        data: {
          storeId,
          type: "rule",
          rule: evaluation.rule,
          productId: product.id,
          shopifyProductId: product.shopifyProductId,
          ...data,
        },
      });
      created += 1;
    }
  }
  const summary = {
    at: new Date().toISOString(),
    trigger,
    suggestions: evaluations.filter((e) => e.rule).length,
    protected: evaluations.filter((e) => e.profitable && e.status.toUpperCase() === "ACTIVE").length,
    created,
    updated,
    expired,
    compareAtPct: share.pct,
    compareAtActive: share.active,
    compareAtWith: share.withCompareAt,
  };
  await prisma.setting.upsert({
    where: { key: "productRulesLastRun" },
    create: { key: "productRulesLastRun", value: summary },
    update: { value: summary },
  });
  return summary;
}

export async function runZombieCheck(storeId: string) {
  const rules = await getRuleSettings();
  const { inputs } = await loadRuleInputs(storeId);
  const zombies = inputs.filter((row) =>
    isZombieProduct(
      { status: row.input.status, advertisedDays: row.advertisedDays, spend: row.input.spend, sales: row.input.sales },
      rules,
    ),
  );
  let created = 0;
  for (const row of zombies) {
    const existing = await prisma.proposal.findFirst({
      where: { productId: row.product.id, type: "zombie", status: { in: ["pending", "approved"] } },
    });
    if (existing) continue;
    await prisma.proposal.create({
      data: {
        storeId,
        type: "zombie",
        rule: "zombie",
        productId: row.product.id,
        shopifyProductId: row.product.shopifyProductId,
        productTitle: row.product.title,
        currentValue: row.product.status,
        proposedValue: "ARCHIVED",
        reasoning: `Zombie: active and advertised ${row.advertisedDays} days (rule: ${rules.zombieDays}), $${row.input.spend.toFixed(2)} spend (rule: under $${rules.zombieMaxSpend}), no sale. Suggest archiving.`,
        payload: { advertisedDays: row.advertisedDays, spend: row.input.spend, needsAdsyCheck: true },
      },
    });
    created += 1;
  }
  const result = {
    at: new Date().toISOString(),
    checked: inputs.filter((row) => row.input.status.toUpperCase() === "ACTIVE").length,
    found: zombies.map((row) => ({ id: row.product.id, title: row.product.title, advertisedDays: row.advertisedDays, spend: row.input.spend })),
    created,
    maxAdvertisedDays: Math.max(0, ...inputs.filter((row) => row.input.status.toUpperCase() === "ACTIVE").map((row) => row.advertisedDays)),
  };
  await prisma.setting.upsert({
    where: { key: "zombieLastRun" },
    create: { key: "zombieLastRun", value: result },
    update: { value: result },
  });
  return result;
}
