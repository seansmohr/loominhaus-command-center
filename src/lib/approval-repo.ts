import type { ApprovalRepository, StoredProposal, ProposalType } from "@/lib/approvals";
import { prisma } from "@/lib/db";

export function prismaApprovalRepository(): ApprovalRepository {
  return {
    async getProposal(id) {
      const row = await prisma.proposal.findUnique({ where: { id } });
      if (!row) return null;
      return {
        id: row.id,
        storeId: row.storeId,
        type: row.type as ProposalType,
        status: row.status as StoredProposal["status"],
        productId: row.productId,
        variantId: row.variantId,
        shopifyProductId: row.shopifyProductId,
        shopifyVariantId: row.shopifyVariantId,
        productTitle: row.productTitle,
        currentValue: row.currentValue,
        proposedValue: row.proposedValue,
        reasoning: row.reasoning,
      };
    },
    async markProposal(id, patch) {
      await prisma.proposal.update({
        where: { id },
        data: {
          status: patch.status,
          decidedAt: patch.decidedAt,
          decidedBy: patch.decidedBy,
          shopifyWriteId: patch.shopifyWriteId,
          error: patch.error,
        },
      });
    },
    async setVariantPrice(variantId, price) {
      await prisma.variant.update({ where: { id: variantId }, data: { price } });
    },
    async setProductTitle(productId, title) {
      await prisma.product.update({ where: { id: productId }, data: { title } });
    },
    async archiveProduct(productId) {
      await prisma.product.update({ where: { id: productId }, data: { status: "ARCHIVED" } });
    },
    async addChange(entry) {
      await prisma.changeLog.create({ data: entry });
    },
  };
}
