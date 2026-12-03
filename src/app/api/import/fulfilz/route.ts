import { prisma } from "@/lib/db";
import { authorizeImport } from "@/lib/import-auth";
import { landedCostOf, normalizeOrderName, reapplyAllFulfilzCosts } from "@/lib/fulfilz-import";
import { getSettings } from "@/lib/queries";
import { rebuildDailyFromOrders } from "@/lib/sync";
import { num } from "@/lib/format";

type Body = {
  capturedAt?: string;
  balance?: number;
  orders?: {
    fulfilzOrderId?: string;
    shopifyOrderName?: string;
    status?: string;
    productCost?: number;
    shippingCost?: number;
    otherFees?: number;
    total?: number;
    trackingNumber?: string | null;
    createdAt?: string | null;
  }[];
};

function money(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export async function POST(request: Request) {
  const unauthorized = authorizeImport(request);
  if (unauthorized) return unauthorized;

  const store = await prisma.store.findFirst({ orderBy: { createdAt: "asc" } });
  if (!store) return Response.json({ error: "No store is set up yet." }, { status: 400 });

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const capturedAt = body.capturedAt ? new Date(body.capturedAt) : new Date();
  if (Number.isNaN(capturedAt.getTime())) {
    return Response.json({ error: "capturedAt must be a valid ISO timestamp." }, { status: 400 });
  }
  if (!Number.isFinite(Number(body.balance))) {
    return Response.json({ error: "balance is required." }, { status: 400 });
  }
  const orders = Array.isArray(body.orders) ? body.orders : [];
  for (const [index, row] of orders.entries()) {
    if (!row?.fulfilzOrderId || !String(row.fulfilzOrderId).trim()) {
      return Response.json({ error: `orders[${index}].fulfilzOrderId is required.` }, { status: 400 });
    }
    if (row.createdAt) {
      const created = new Date(row.createdAt);
      if (Number.isNaN(created.getTime())) {
        return Response.json({ error: `createdAt for ${row.fulfilzOrderId} is not a valid timestamp.` }, { status: 400 });
      }
    }
  }

  const existingSnapshot = await prisma.fulfilzSnapshot.findUnique({
    where: { storeId_capturedAt: { storeId: store.id, capturedAt } },
  });
  const snapshot = await prisma.fulfilzSnapshot.upsert({
    where: { storeId_capturedAt: { storeId: store.id, capturedAt } },
    create: { storeId: store.id, capturedAt, balance: Number(body.balance) },
    update: { balance: Number(body.balance) },
  });

  const imported: { id: string; fulfilzOrderId: string; shopifyOrderName: string | null }[] = [];
  for (const row of orders) {
    const fulfilzOrderId = String(row.fulfilzOrderId).trim();
    const shopifyOrderName = normalizeOrderName(row.shopifyOrderName) || null;
    const productCost = money(row.productCost);
    const shippingCost = money(row.shippingCost);
    const otherFees = money(row.otherFees);
    const total = money(row.total) || landedCostOf({ productCost, shippingCost, otherFees, total: money(row.total) });
    const fulfilzCreatedAt = row.createdAt ? new Date(row.createdAt) : null;

    const record = await prisma.fulfilzOrder.upsert({
      where: { storeId_fulfilzOrderId: { storeId: store.id, fulfilzOrderId } },
      create: {
        storeId: store.id,
        fulfilzOrderId,
        shopifyOrderName,
        status: String(row.status ?? "").trim() || "unknown",
        productCost,
        shippingCost,
        otherFees,
        total,
        trackingNumber: row.trackingNumber?.trim() || null,
        fulfilzCreatedAt,
        capturedAt,
      },
      update: {
        shopifyOrderName,
        status: String(row.status ?? "").trim() || "unknown",
        productCost,
        shippingCost,
        otherFees,
        total,
        trackingNumber: row.trackingNumber?.trim() || null,
        fulfilzCreatedAt,
        capturedAt,
      },
    });
    imported.push({ id: record.id, fulfilzOrderId, shopifyOrderName });
  }

  const settings = await getSettings();
  const applied = await reapplyAllFulfilzCosts(store.id, settings.cogs.maxPercent);
  await rebuildDailyFromOrders(store.id);

  const message = `Imported ${imported.length} Fulfilz order${imported.length === 1 ? "" : "s"} as ${applied.orders.length} Shopify order${applied.orders.length === 1 ? "" : "s"}. Balance ${Number(body.balance).toFixed(2)}.`;
  const existingRun = await prisma.syncRun.findFirst({
    where: { storeId: store.id, source: "fulfilz", startedAt: capturedAt },
    orderBy: { finishedAt: "desc" },
  });
  if (existingRun) {
    await prisma.syncRun.update({
      where: { id: existingRun.id },
      data: { status: "success", message, finishedAt: new Date() },
    });
  } else {
    await prisma.syncRun.create({
      data: {
        storeId: store.id,
        source: "fulfilz",
        status: "success",
        message,
        startedAt: capturedAt,
        finishedAt: new Date(),
      },
    });
  }

  return Response.json({
    ok: true,
    snapshotId: snapshot.id,
    snapshotReused: Boolean(existingSnapshot),
    capturedAt: capturedAt.toISOString(),
    balance: num(body.balance),
    imported,
    orders: applied.orders,
    variantsUpdated: applied.variantsUpdated,
    unmatched: applied.orders.filter((row) => !row.matched).map((row) => row.orderName),
  });
}

export async function DELETE(request: Request) {
  const unauthorized = authorizeImport(request);
  if (unauthorized) return unauthorized;

  let body: { fulfilzOrderIds?: string[]; snapshotIds?: string[] } = {};
  try {
    body = (await request.json()) as { fulfilzOrderIds?: string[]; snapshotIds?: string[] };
  } catch {
    body = {};
  }
  const ids = (body.fulfilzOrderIds ?? []).map((id) => String(id).trim()).filter(Boolean);
  const snapshotIds = (body.snapshotIds ?? []).map((id) => String(id).trim()).filter(Boolean);
  if (ids.length === 0 && snapshotIds.length === 0) {
    return Response.json({ error: "fulfilzOrderIds or snapshotIds is required." }, { status: 400 });
  }
  const orders = ids.length
    ? await prisma.fulfilzOrder.deleteMany({ where: { fulfilzOrderId: { in: ids } } })
    : { count: 0 };
  const snapshots = snapshotIds.length
    ? await prisma.fulfilzSnapshot.deleteMany({ where: { id: { in: snapshotIds } } })
    : { count: 0 };
  return Response.json({ ok: true, deletedOrders: orders.count, deletedSnapshots: snapshots.count });
}
