import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const { id } = await context.params;
  await prisma.issue.update({
    where: { id },
    data: { status: "resolved", resolvedAt: new Date() },
  });
  return Response.json({ ok: true });
}
