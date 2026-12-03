import { prisma } from "@/lib/db";
import { cogsPercent, round2, suggestPrice } from "@/lib/calculations";
import { num } from "@/lib/format";

export type FulfilzOrderInput = {
  fulfilzOrderId: string;
  shopifyOrderName?: string | null;
  status: string;
  productCost: number;
  shippingCost: number;
  otherFees: number;
  total?: number;
  trackingNumber?: string | null;
  createdAt?: string | null;
};

export type FulfilzCostParts = {
  shopifyOrderName?: string | null;
  productCost: number;
  shippingCost: number;
  otherFees: number;
  total?: number;
};

export type FulfilzOrderCogsRow = {
  orderId: string | null;
  orderName: string;
  titles: string;
  quantity: number;
  paid: number;
  landed: number;
  unitLanded: number | null;
  cogsPercent: number | null;
  flagged: boolean;
  suggestedPrice: number | null;
  fulfilzOrderIds: string[];
  fulfilzCount: number;
};

export function normalizeOrderName(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "";
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

/** Landed cost for an order: product + shipping + per-order fees. Falls back to `total` if the parts are missing. */
export function landedCostOf(input: {
  productCost: number;
  shippingCost: number;
  otherFees: number;
  total?: number;
}): number {
  const parts = round2(input.productCost + input.shippingCost + input.otherFees);
  if (parts > 0) return parts;
  if (Number.isFinite(input.total) && (input.total as number) > 0) return round2(input.total as number);
  return parts;
}

/** Amount the customer actually paid on a line, after discounts and refunds. */
export function linePaidAmount(line: { price: number; quantity: number; refunded?: number }): number {
  return Math.max(0, round2(line.price * line.quantity - (line.refunded ?? 0)));
}

/** What the customer actually paid for the Shopify order (gross total minus refunds). */
export function orderPaidAmount(order: { total?: number; refunded?: number; lines?: { price: number; quantity: number; refunded?: number }[] }): number {
  if (order.total != null && Number.isFinite(order.total)) {
    return Math.max(0, round2(order.total - (order.refunded ?? 0)));
  }
  const lines = order.lines ?? [];
  return round2(lines.reduce((sum, line) => sum + linePaidAmount(line), 0));
}

/**
 * Split a Shopify order's total landed cost across its lines.
 * A single product (one SKU, or a $0-paid order) is split by quantity so two
 * units of Dani each get the same unit cost. Several products share the cost
 * in proportion to what the customer paid for each line.
 */
export function allocateLandedCost(
  landed: number,
  lines: { id?: string; sku: string; price: number; quantity: number; refunded?: number }[],
): { sku: string; lineId?: string; quantity: number; paid: number; unitCogs: number; share: number }[] {
  const prepared = lines.map((line) => ({
    lineId: line.id,
    sku: line.sku,
    quantity: line.quantity,
    paid: linePaidAmount(line),
  }));
  const paidTotal = round2(prepared.reduce((sum, line) => sum + line.paid, 0));
  const skuCount = new Set(prepared.map((line) => line.sku).filter(Boolean)).size;
  if (landed <= 0 || prepared.length === 0) {
    return prepared.map((line) => ({ ...line, unitCogs: 0, share: 0 }));
  }
  const useQuantity = skuCount <= 1 || paidTotal <= 0;
  if (useQuantity) {
    const withQty = prepared.filter((line) => line.quantity > 0);
    const qtyTotal = withQty.reduce((sum, line) => sum + line.quantity, 0);
    return prepared.map((line) => {
      const share = qtyTotal > 0 && line.quantity > 0 ? line.quantity / qtyTotal : 0;
      const unitCogs = line.quantity > 0 ? round2((landed * share) / line.quantity) : 0;
      return { ...line, unitCogs, share };
    });
  }
  return prepared.map((line) => {
    const share = line.paid / paidTotal;
    const unitCogs = line.quantity > 0 ? round2((landed * share) / line.quantity) : 0;
    return { ...line, unitCogs, share };
  });
}

export function isCogsFlagged(landed: number, paid: number, maxPercent = 35): boolean {
  const percent = cogsPercent(landed, paid);
  return percent != null && percent > maxPercent;
}

/** Quantity-weighted average of per-unit landed costs. This is the mix Profit uses when it sums line COGS. */
export function weightedUnitLanded(lines: { quantity: number; unitCogs: number }[]): number | null {
  const qty = lines.reduce((sum, line) => sum + line.quantity, 0);
  if (qty <= 0) return null;
  return round2(lines.reduce((sum, line) => sum + line.unitCogs * line.quantity, 0) / qty);
}

export function groupLandedByShopifyOrder(
  rows: (FulfilzCostParts & { fulfilzOrderId?: string })[],
): Map<string, { landed: number; fulfilzOrderIds: string[]; count: number }> {
  const groups = new Map<string, { landed: number; fulfilzOrderIds: string[]; count: number }>();
  for (const row of rows) {
    const name = normalizeOrderName(row.shopifyOrderName);
    if (!name) continue;
    const current = groups.get(name) ?? { landed: 0, fulfilzOrderIds: [], count: 0 };
    current.landed = round2(current.landed + landedCostOf(row));
    if (row.fulfilzOrderId) current.fulfilzOrderIds.push(row.fulfilzOrderId);
    current.count += 1;
    groups.set(name, current);
  }
  return groups;
}

export function buildFulfilzOrderCogs(
  shopifyOrders: {
    id: string;
    name: string;
    total?: number;
    refunded?: number;
    lines: { title: string; sku: string; price: number; quantity: number; refunded?: number }[];
  }[],
  fulfilzRows: (FulfilzCostParts & { fulfilzOrderId: string })[],
  maxPercent = 35,
): FulfilzOrderCogsRow[] {
  const ordersByName = new Map<string, (typeof shopifyOrders)[number]>();
  for (const order of shopifyOrders) {
    const name = normalizeOrderName(order.name);
    if (name) ordersByName.set(name.toLowerCase(), order);
  }
  const groups = groupLandedByShopifyOrder(fulfilzRows);
  const rows: FulfilzOrderCogsRow[] = [];
  for (const [name, group] of groups) {
    const order = ordersByName.get(name.toLowerCase()) ?? null;
    const lines = order
      ? order.lines.map((line) => ({
          sku: line.sku,
          title: line.title,
          price: line.price,
          quantity: line.quantity,
          refunded: line.refunded,
        }))
      : [];
    const allocations = allocateLandedCost(group.landed, lines);
    const paid = order
      ? orderPaidAmount({ total: order.total, refunded: order.refunded, lines })
      : round2(allocations.reduce((sum, line) => sum + line.paid, 0));
    const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    const unitLanded = quantity > 0 ? round2(group.landed / quantity) : weightedUnitLanded(allocations);
    const percent = paid > 0 ? cogsPercent(group.landed, paid) : null;
    const flagged = isCogsFlagged(group.landed, paid, maxPercent);
    rows.push({
      orderId: order?.id ?? null,
      orderName: order?.name ?? name,
      titles: [...new Set(lines.map((line) => line.title).filter(Boolean))].join(", "),
      quantity,
      paid,
      landed: group.landed,
      unitLanded,
      cogsPercent: percent,
      flagged,
      suggestedPrice: flagged && unitLanded != null ? suggestPrice(unitLanded, maxPercent) : null,
      fulfilzOrderIds: group.fulfilzOrderIds,
      fulfilzCount: group.count,
    });
  }
  return rows.sort((a, b) => Number(b.flagged) - Number(a.flagged) || a.orderName.localeCompare(b.orderName));
}

export async function applyGroupedFulfilzCostsToOrder(
  storeId: string,
  shopifyOrderName: string,
  landed: number,
  maxPercent = 35,
): Promise<{
  matched: boolean;
  orderId: string | null;
  orderName: string | null;
  paid: number;
  landed: number;
  unitLanded: number | null;
  cogsPercent: number | null;
  flagged: boolean;
  suggestedPrice: number | null;
  linesUpdated: number;
}> {
  const name = normalizeOrderName(shopifyOrderName);
  if (!name) {
    return {
      matched: false,
      orderId: null,
      orderName: null,
      paid: 0,
      landed,
      unitLanded: null,
      cogsPercent: null,
      flagged: false,
      suggestedPrice: null,
      linesUpdated: 0,
    };
  }
  const orders = await prisma.order.findMany({
    where: { storeId },
    include: { lines: true },
  });
  const order = orders.find((row) => normalizeOrderName(row.name).toLowerCase() === name.toLowerCase()) ?? null;
  if (!order) {
    return {
      matched: false,
      orderId: null,
      orderName: name,
      paid: 0,
      landed,
      unitLanded: null,
      cogsPercent: null,
      flagged: false,
      suggestedPrice: null,
      linesUpdated: 0,
    };
  }
  const lineInputs = order.lines.map((line) => ({
    id: line.id,
    sku: line.sku,
    price: num(line.price),
    quantity: line.quantity,
    refunded: num(line.refunded),
  }));
  const allocations = allocateLandedCost(landed, lineInputs);
  const paid = orderPaidAmount({ total: num(order.total), refunded: num(order.refunded), lines: lineInputs });
  const quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  const unitLanded = quantity > 0 ? round2(landed / quantity) : null;
  const percent = paid > 0 ? cogsPercent(landed, paid) : null;
  const flagged = isCogsFlagged(landed, paid, maxPercent);
  let linesUpdated = 0;
  for (const allocation of allocations) {
    if (!allocation.lineId) continue;
    await prisma.orderLine.update({
      where: { id: allocation.lineId },
      data: { cogs: allocation.unitCogs },
    });
    linesUpdated += 1;
  }
  return {
    matched: true,
    orderId: order.id,
    orderName: order.name,
    paid,
    landed,
    unitLanded,
    cogsPercent: percent,
    flagged,
    suggestedPrice: flagged && unitLanded != null ? suggestPrice(unitLanded, maxPercent) : null,
    linesUpdated,
  };
}

/** Set each variant's catalog landed cost to the quantity-weighted average of Fulfilz-backed order lines. */
export async function refreshVariantLandedCosts(storeId: string) {
  const linked = await prisma.fulfilzOrder.findMany({
    where: { storeId, orderId: { not: null } },
    select: { orderId: true },
  });
  const orderIds = [...new Set(linked.map((row) => row.orderId).filter((id): id is string => Boolean(id)))];
  if (orderIds.length === 0) return 0;
  const lines = await prisma.orderLine.findMany({
    where: { orderId: { in: orderIds } },
    select: { sku: true, quantity: true, cogs: true },
  });
  const bySku = new Map<string, { quantity: number; unitCogs: number }[]>();
  for (const line of lines) {
    if (!line.sku || num(line.cogs) <= 0 || line.quantity <= 0) continue;
    const current = bySku.get(line.sku) ?? [];
    current.push({ quantity: line.quantity, unitCogs: num(line.cogs) });
    bySku.set(line.sku, current);
  }
  let variantsUpdated = 0;
  for (const [sku, skuLines] of bySku) {
    const unit = weightedUnitLanded(skuLines);
    if (unit == null) continue;
    const result = await prisma.variant.updateMany({
      where: { sku, product: { storeId } },
      data: { landedCost: unit, costSource: "fulfilz" },
    });
    variantsUpdated += result.count;
  }
  return variantsUpdated;
}

export async function reapplyAllFulfilzCosts(storeId: string, maxPercent = 35) {
  const rows = await prisma.fulfilzOrder.findMany({ where: { storeId } });
  const groups = groupLandedByShopifyOrder(
    rows.map((row) => ({
      fulfilzOrderId: row.fulfilzOrderId,
      shopifyOrderName: row.shopifyOrderName,
      productCost: num(row.productCost),
      shippingCost: num(row.shippingCost),
      otherFees: num(row.otherFees),
      total: num(row.total),
    })),
  );
  const idGroups = new Map<string, string[]>();
  for (const row of rows) {
    const name = normalizeOrderName(row.shopifyOrderName);
    if (!name) continue;
    idGroups.set(name, [...(idGroups.get(name) ?? []), row.id]);
  }
  const results = [];
  for (const [name, group] of groups) {
    const applied = await applyGroupedFulfilzCostsToOrder(storeId, name, group.landed, maxPercent);
    const ids = idGroups.get(name) ?? [];
    if (applied.orderId && ids.length) {
      await prisma.fulfilzOrder.updateMany({ where: { id: { in: ids } }, data: { orderId: applied.orderId } });
    }
    results.push({ ...applied, fulfilzOrderIds: group.fulfilzOrderIds, fulfilzCount: group.count });
  }
  const variantsUpdated = await refreshVariantLandedCosts(storeId);
  return { orders: results, variantsUpdated };
}
