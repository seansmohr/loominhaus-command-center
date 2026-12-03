import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json()) as { productId?: string };
  const product = await prisma.product.findUnique({ where: { id: body.productId ?? "" } });
  if (!product) return Response.json({ error: "Product not found" }, { status: 404 });
  const existing = await prisma.proposal.findFirst({
    where: { productId: product.id, type: "zombie", status: "pending" },
  });
  if (existing) return Response.json({ ok: true, id: existing.id });
  const proposal = await prisma.proposal.create({
    data: {
      storeId: product.storeId,
      type: "zombie",
      productId: product.id,
      shopifyProductId: product.shopifyProductId,
      productTitle: product.title,
      currentValue: product.status,
      proposedValue: "ARCHIVED",
      reasoning: "Queued for removal. Nothing is archived until this is approved.",
    },
  });
  return Response.json({ ok: true, id: proposal.id });
}
