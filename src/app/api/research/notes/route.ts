import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json()) as { storeId?: string; competitor?: string; observation?: string; productName?: string };
  if (!body.storeId || !body.competitor || !body.observation) {
    return Response.json({ error: "storeId, competitor, and observation are required" }, { status: 400 });
  }
  const note = await prisma.competitorNote.create({
    data: {
      storeId: body.storeId,
      competitor: body.competitor,
      observation: body.observation,
      productName: body.productName,
    },
  });
  return Response.json({ ok: true, id: note.id });
}
