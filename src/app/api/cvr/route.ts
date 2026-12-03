import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json()) as { storeId?: string; title?: string; description?: string };
  if (!body.storeId || !body.title || !body.description) {
    return Response.json({ error: "storeId, title, and description are required" }, { status: 400 });
  }
  const change = await prisma.changeLog.create({
    data: {
      storeId: body.storeId,
      source: "manual",
      title: body.title,
      description: body.description,
      occurredAt: new Date(),
    },
  });
  return Response.json({ ok: true, id: change.id });
}
