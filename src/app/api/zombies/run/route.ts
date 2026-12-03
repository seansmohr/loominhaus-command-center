import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";
import { runZombieCheck } from "@/lib/product-rules-run";

export async function POST() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const store = await prisma.store.findFirst({ orderBy: { createdAt: "asc" } });
  if (!store) return Response.json({ error: "No store yet" }, { status: 400 });
  return Response.json({ ok: true, ...(await runZombieCheck(store.id)) });
}
