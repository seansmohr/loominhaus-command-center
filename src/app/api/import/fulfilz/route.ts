import { prisma } from "@/lib/db";
import { authorizeImport } from "@/lib/import-auth";
import { applyFulfilzCostsToOrder, normalizeOrderName, landedCostOf } from "@/lib/fulfilz-import";
import { getSettings } from "@/lib/queries";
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
  }

  const snapshot = await prisma.fulfilzSnapshot.create({
    data: { storeId: store.id, capturedAt, balance: Number(body.balance) },
  });

  const settings = await getSettings();
  const maxPercent = settings.cogs.maxPercent;
  const imported: Record<string, unknown>[] = [];

  for (const row of orders) {
    const fulfilzOrderId = String(row.fulfilzOrderId).trim();
    const shopifyOrderName = normalizeOrderName(row.shopifyOrderName) || null;
    const productCost = money(row.productCost);
    const shippingCost = money(row.shippingCost);
    const otherFees = money(row.otherFees);
    const total = money(row.total) || landedCostOf({ productCost, shippingCost, otherFees, total: money(row.total) });
    const fulfilzCreatedAt = row.createdAt ? new Date(row.createdAt) : null;
    if (fulfilzCreatedAt && Number.isNaN(fulfilzCreatedAt.getTime())) {
      return Response.json({ error: `createdAt for ${fulfilzOrderId} is not a valid timestamp.` }, { status: 400 });
    }

    const applied = await applyFulfilzCostsToOrder(
      store.id,
      { shopifyOrderName, productCost, shippingCost, otherFees, total },
      maxPercent,
    );

    const record = await prisma.fulfilzOrder.upsert({
      where: { storeId_fulfilzOrderId: { storeId: store.id, fulfilzOrderId } },
      create: {
        storeId: store.id,
        fulfilzOrderId,
        shopifyOrderName,
        orderId: applied.orderId,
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
        orderId: applied.orderId,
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

    imported.push({
      id: record.id,
      fulfilzOrderId,
      shopifyOrderName,
      matched: applied.matched,
      orderName: applied.orderName,
      landed: applied.landed,
      paid: applied.paid,
      cogsPercent: applied.cogsPercent,
      flagged: applied.flagged,
      suggestedPrice: applied.suggestedPrice,
      linesUpdated: applied.linesUpdated,
      variantsUpdated: applied.variantsUpdated,
    });
  }

  await prisma.syncRun.create({
    data: {
      storeId: store.id,
      source: "fulfilz",
      status: "success",
      message: `Imported ${imported.length} Fulfilz order${imported.length === 1 ? "" : "s"}. Balance ${Number(body.balance).toFixed(2)}.`,
      startedAt: capturedAt,
      finishedAt: new Date(),
    },
  });

  return Response.json({
    ok: true,
    snapshotId: snapshot.id,
    capturedAt: capturedAt.toISOString(),
    balance: num(body.balance),
    imported,
    unmatched: imported.filter((row) => !row.matched).map((row) => row.fulfilzOrderId),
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
