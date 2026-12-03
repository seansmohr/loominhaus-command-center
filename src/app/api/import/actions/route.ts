import { prisma } from "@/lib/db";
import { authorizeImport } from "@/lib/import-auth";

/** Build reads the approved queue here, applies each item in Shopify (after Adsy checks live price/compare-at changes), then marks it applied. */
export async function GET(request: Request) {
  const unauthorized = authorizeImport(request);
  if (unauthorized) return unauthorized;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "approved";
  const rows = await prisma.proposal.findMany({
    where: { status },
    orderBy: { decidedAt: "asc" },
  });
  return Response.json({
    ok: true,
    actions: rows.map((row) => ({
      id: row.id,
      type: row.type,
      rule: row.rule,
      productTitle: row.productTitle,
      shopifyProductId: row.shopifyProductId,
      shopifyVariantId: row.shopifyVariantId,
      currentValue: row.currentValue,
      proposedValue: row.proposedValue,
      reasoning: row.reasoning,
      payload: row.payload,
      approvedAt: row.decidedAt?.toISOString() ?? null,
      appliedAt: row.appliedAt?.toISOString() ?? null,
      appliedNote: row.appliedNote,
    })),
  });
}

/** Body: { id, status: "applied" | "approved" | "failed", note? } */
export async function POST(request: Request) {
  const unauthorized = authorizeImport(request);
  if (unauthorized) return unauthorized;
  const body = (await request.json().catch(() => ({}))) as { id?: string; status?: string; note?: string };
  const status = body.status ?? "applied";
  if (!body.id) return Response.json({ error: "id is required" }, { status: 400 });
  if (!["applied", "approved", "failed"].includes(status)) {
    return Response.json({ error: "status must be applied, approved or failed" }, { status: 400 });
  }
  const row = await prisma.proposal.findUnique({ where: { id: body.id } });
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  if (!["approved", "applied", "failed"].includes(row.status)) {
    return Response.json({ error: `Only approved items can be marked (this one is ${row.status}).` }, { status: 409 });
  }
  const updated = await prisma.proposal.update({
    where: { id: row.id },
    data: {
      status,
      appliedAt: status === "applied" ? new Date() : null,
      appliedNote: body.note?.slice(0, 1000) ?? null,
      error: status === "failed" ? body.note?.slice(0, 1000) ?? "Build could not apply it" : null,
    },
  });
  if (status === "applied") {
    await prisma.changeLog.create({
      data: {
        storeId: row.storeId,
        source: "build",
        title: `${row.productTitle}: ${row.proposedValue}`.slice(0, 200),
        description: `Applied by Build after approval. ${body.note ?? ""}`.trim(),
        occurredAt: new Date(),
      },
    });
  }
  return Response.json({ ok: true, id: updated.id, status: updated.status });
}
