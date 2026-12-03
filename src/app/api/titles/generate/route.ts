import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";
import { suggestTitle } from "@/lib/titles";

export async function POST() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const keywords = await prisma.keywordVolume.findMany();
  const products = await prisma.product.findMany({ where: { status: "ACTIVE" } });
  let created = 0;
  for (const product of products) {
    const suggestion = suggestTitle({
      currentTitle: product.title,
      productType: product.productType,
      tags: product.tags,
      keywords,
    });
    if (!suggestion.changed) continue;
    const pending = await prisma.proposal.findFirst({
      where: { productId: product.id, type: "title", status: "pending" },
    });
    if (pending) {
      await prisma.proposal.update({
        where: { id: pending.id },
        data: { proposedValue: suggestion.title, reasoning: suggestion.reasoning.join(" ") },
      });
    } else {
      await prisma.proposal.create({
        data: {
          storeId: product.storeId,
          type: "title",
          productId: product.id,
          shopifyProductId: product.shopifyProductId,
          productTitle: product.title,
          currentValue: product.title,
          proposedValue: suggestion.title,
          reasoning: suggestion.reasoning.join(" "),
        },
      });
      created += 1;
    }
  }
  return Response.json({ ok: true, created });
}
