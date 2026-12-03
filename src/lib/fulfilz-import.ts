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
  if (landed <= 0 || prepared.length === 0) {
    return prepared.map((line) => ({ ...line, unitCogs: 0, share: 0 }));
  }
  if (paidTotal <= 0) {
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

export async function applyFulfilzCostsToOrder(
  storeId: string,
  fulfilz: { shopifyOrderName?: string | null; productCost: number; shippingCost: number; otherFees: number; total: number },
  maxPercent = 35,
): Promise<{
  matched: boolean;
  orderId: string | null;
  orderName: string | null;
  paid: number;
  landed: number;
  cogsPercent: number | null;
  flagged: boolean;
  suggestedPrice: number | null;
  linesUpdated: number;
  variantsUpdated: number;
}> {
  const name = normalizeOrderName(fulfilz.shopifyOrderName);
  const landed = landedCostOf(fulfilz);
  if (!name) {
    return {
      matched: false,
      orderId: null,
      orderName: null,
      paid: 0,
      landed,
      cogsPercent: null,
      flagged: false,
      suggestedPrice: null,
      linesUpdated: 0,
      variantsUpdated: 0,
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
      cogsPercent: null,
      flagged: false,
      suggestedPrice: null,
      linesUpdated: 0,
      variantsUpdated: 0,
    };
  }
  const allocations = allocateLandedCost(
    landed,
    order.lines.map((line) => ({
      id: line.id,
      sku: line.sku,
      price: num(line.price),
      quantity: line.quantity,
      refunded: num(line.refunded),
    })),
  );
  const paid = round2(allocations.reduce((sum, line) => sum + line.paid, 0));
  const percent = paid > 0 ? cogsPercent(landed, paid) : null;
  const flagged = isCogsFlagged(landed, paid, maxPercent);
  let linesUpdated = 0;
  let variantsUpdated = 0;
  for (const allocation of allocations) {
    if (!allocation.lineId) continue;
    await prisma.orderLine.update({
      where: { id: allocation.lineId },
      data: { cogs: allocation.unitCogs },
    });
    linesUpdated += 1;
    if (!allocation.sku) continue;
    const result = await prisma.variant.updateMany({
      where: { sku: allocation.sku, product: { storeId } },
      data: { landedCost: allocation.unitCogs, costSource: "fulfilz" },
    });
    variantsUpdated += result.count;
  }
  return {
    matched: true,
    orderId: order.id,
    orderName: order.name,
    paid,
    landed,
    cogsPercent: percent,
    flagged,
    suggestedPrice: flagged ? suggestPrice(landed, maxPercent) : null,
    linesUpdated,
    variantsUpdated,
  };
}

export async function reapplyAllFulfilzCosts(storeId: string, maxPercent = 35) {
  const rows = await prisma.fulfilzOrder.findMany({ where: { storeId } });
  const results = [];
  for (const row of rows) {
    const applied = await applyFulfilzCostsToOrder(
      storeId,
      {
        shopifyOrderName: row.shopifyOrderName,
        productCost: num(row.productCost),
        shippingCost: num(row.shippingCost),
        otherFees: num(row.otherFees),
        total: num(row.total),
      },
      maxPercent,
    );
    if (applied.orderId && applied.orderId !== row.orderId) {
      await prisma.fulfilzOrder.update({ where: { id: row.id }, data: { orderId: applied.orderId } });
    }
    results.push(applied);
  }
  return results;
}
