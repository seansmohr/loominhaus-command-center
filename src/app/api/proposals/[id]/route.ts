import { decideProposal } from "@/lib/approvals";
import { prismaApprovalRepository } from "@/lib/approval-repo";
import { getShopifyClient } from "@/lib/shopify";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: "approve" | "reject" };
  if (body.action !== "approve" && body.action !== "reject") {
    return Response.json({ error: "action must be approve or reject" }, { status: 400 });
  }
  const result = await decideProposal(prismaApprovalRepository(), getShopifyClient(), {
    id,
    action: body.action,
    actor: "owner",
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, shopifyWriteId: result.shopifyWriteId ?? null });
}
