import { prisma } from "@/lib/db";
import { authorizeImport } from "@/lib/import-auth";
import { isOpenCsStatus, normalizeCsItemType, parseRundownDate, type CsItemType } from "@/lib/cs-rundown";

type ItemBody = {
  type?: string;
  customer?: string | null;
  orderName?: string | null;
  status?: string;
  note?: string;
  link?: string | null;
};

export async function POST(request: Request) {
  const unauthorized = authorizeImport(request);
  if (unauthorized) return unauthorized;

  const store = await prisma.store.findFirst({ orderBy: { createdAt: "asc" } });
  if (!store) return Response.json({ error: "No store is set up yet." }, { status: 400 });

  let body: { date?: string; summary?: string; items?: ItemBody[] };
  try {
    body = (await request.json()) as { date?: string; summary?: string; items?: ItemBody[] };
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const date = parseRundownDate(body.date);
  if (!date) return Response.json({ error: "date is required as YYYY-MM-DD." }, { status: 400 });
  if (typeof body.summary !== "string") {
    return Response.json({ error: "summary is required." }, { status: 400 });
  }
  const items = Array.isArray(body.items) ? body.items : [];
  const parsed: {
    type: CsItemType;
    customer: string | null;
    orderName: string | null;
    status: string;
    note: string;
    link: string | null;
  }[] = [];
  for (const [index, item] of items.entries()) {
    const type = normalizeCsItemType(item.type);
    if (!type) {
      return Response.json(
        { error: `items[${index}].type must be ticket, refund_request, delay, return, or other.` },
        { status: 400 },
      );
    }
    if (!String(item.status ?? "").trim()) {
      return Response.json({ error: `items[${index}].status is required.` }, { status: 400 });
    }
    parsed.push({
      type,
      customer: item.customer?.trim() || null,
      orderName: item.orderName?.trim() || null,
      status: String(item.status).trim(),
      note: String(item.note ?? ""),
      link: item.link?.trim() || null,
    });
  }

  const rundown = await prisma.$transaction(async (tx) => {
    const existing = await tx.csRundown.findUnique({
      where: { storeId_date: { storeId: store.id, date } },
    });
    const row = existing
      ? await tx.csRundown.update({
          where: { id: existing.id },
          data: { summary: body.summary as string },
        })
      : await tx.csRundown.create({
          data: { storeId: store.id, date, summary: body.summary as string },
        });
    await tx.csRundownItem.deleteMany({ where: { rundownId: row.id } });
    if (parsed.length) {
      await tx.csRundownItem.createMany({ data: parsed.map((item) => ({ ...item, rundownId: row.id })) });
    }
    return tx.csRundown.findUniqueOrThrow({ where: { id: row.id }, include: { items: true } });
  });

  const openItems = rundown.items.filter((item) => isOpenCsStatus(item.status)).length;
  return Response.json({
    ok: true,
    id: rundown.id,
    date: body.date,
    itemCount: rundown.items.length,
    openItems,
  });
}

export async function DELETE(request: Request) {
  const unauthorized = authorizeImport(request);
  if (unauthorized) return unauthorized;

  let body: { date?: string; id?: string } = {};
  try {
    body = (await request.json()) as { date?: string; id?: string };
  } catch {
    body = {};
  }
  if (body.id) {
    await prisma.csRundown.deleteMany({ where: { id: body.id } });
    return Response.json({ ok: true, deleted: 1 });
  }
  const date = parseRundownDate(body.date);
  if (!date) return Response.json({ error: "date (YYYY-MM-DD) or id is required." }, { status: 400 });
  const result = await prisma.csRundown.deleteMany({ where: { date } });
  return Response.json({ ok: true, deleted: result.count });
}
