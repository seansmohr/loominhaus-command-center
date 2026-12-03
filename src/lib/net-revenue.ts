import { storeToday, windowStart } from "@/lib/google-ads-core";
import { num } from "@/lib/format";

export function lineNetRevenue(line: { price: number; quantity: number; refunded: number }): number {
  return Math.max(0, round2(line.price * line.quantity - line.refunded));
}

export function orderNetRevenue(order: { total: number; refunded: number }): number {
  return round2(order.total - order.refunded);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export type NetWindows = { d7: number; d14: number; d30: number };

/** Sum Shopify line net revenue (after-discount unit price * qty minus refunds) per product for 7/14/30-day windows. */
export function netRevenueByProduct<
  T extends { id: string; variants: { sku: string }[] },
  L extends { sku: string; price: unknown; quantity: number; refunded?: unknown },
>(
  products: T[],
  orders: { createdAt: Date; lines: L[] }[],
  today: string,
  timeZone = "America/Los_Angeles",
): Map<string, NetWindows> {
  const skuToProduct = new Map<string, string>();
  for (const product of products) {
    for (const variant of product.variants) {
      const sku = variant.sku?.trim().toLowerCase();
      if (sku) skuToProduct.set(sku, product.id);
    }
  }
  const empty = (): NetWindows => ({ d7: 0, d14: 0, d30: 0 });
  const map = new Map<string, NetWindows>();
  const start7 = windowStart(today, 7);
  const start14 = windowStart(today, 14);
  const start30 = windowStart(today, 30);
  for (const order of orders) {
    const date = storeToday(timeZone, order.createdAt);
    if (date > today || date < start30) continue;
    for (const line of order.lines) {
      const productId = skuToProduct.get(line.sku.trim().toLowerCase());
      if (!productId) continue;
      const net = lineNetRevenue({
        price: num(line.price),
        quantity: line.quantity,
        refunded: num(line.refunded),
      });
      const current = map.get(productId) ?? empty();
      current.d30 = round2(current.d30 + net);
      if (date >= start14) current.d14 = round2(current.d14 + net);
      if (date >= start7) current.d7 = round2(current.d7 + net);
      map.set(productId, current);
    }
  }
  return map;
}
