import { parseCostCsv } from "@/lib/csv";
import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json()) as { csv?: string };
  const rows = parseCostCsv(body.csv ?? "");
  let updated = 0;
  for (const row of rows) {
    const result = await prisma.variant.updateMany({
      where: { sku: row.sku },
      data: { landedCost: row.landedCost, costSource: "csv" },
    });
    updated += result.count;
  }
  return Response.json({ ok: true, updated, parsed: rows.length });
}
