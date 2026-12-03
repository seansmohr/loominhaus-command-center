import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json()) as { variantId?: string; landedCost?: number };
  if (!body.variantId || !Number.isFinite(body.landedCost)) {
    return Response.json({ error: "variantId and landedCost are required" }, { status: 400 });
  }
  await prisma.variant.update({
    where: { id: body.variantId },
    data: { landedCost: body.landedCost, costSource: "manual" },
  });
  return Response.json({ ok: true });
}
