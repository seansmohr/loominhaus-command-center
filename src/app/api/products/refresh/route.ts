import { requireOwner } from "@/lib/guard";
import { prisma } from "@/lib/db";
import { buildProductsSnapshot } from "@/lib/product-snapshot";

export async function POST() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const stores = await prisma.store.findMany({ select: { id: true } });
  let snapshot = null;
  for (const store of stores) snapshot = await buildProductsSnapshot(store.id, "manual");
  return Response.json({ ok: true, at: snapshot?.at ?? null, recommendations: snapshot?.rows.length ?? 0 });
}
