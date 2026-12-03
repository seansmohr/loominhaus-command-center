import { prisma } from "@/lib/db";
import { queueDecision } from "@/lib/approvals";
import { requireOwner } from "@/lib/guard";

/** Approve queues the item for Build; nothing is written to Shopify from the dashboard. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: "approve" | "reject"; option?: number };
  if (body.action !== "approve" && body.action !== "reject") {
    return Response.json({ error: "action must be approve or reject" }, { status: 400 });
  }
  const proposal = await prisma.proposal.findUnique({ where: { id } });
  const result = queueDecision(proposal, {
    action: body.action,
    option: body.option == null ? undefined : Number(body.option),
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  await prisma.proposal.update({ where: { id }, data: result.patch });
  return Response.json({ ok: true, status: result.patch.status, queuedForBuild: result.patch.status === "approved" });
}
