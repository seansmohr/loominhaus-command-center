import { IntegrationError } from "@/lib/errors";

export type ProposalType = "price" | "title" | "zombie" | "rule";

export type StoredProposal = {
  id: string;
  storeId: string;
  type: ProposalType;
  status: "pending" | "approved" | "rejected";
  productId: string;
  variantId: string | null;
  shopifyProductId: string;
  shopifyVariantId: string | null;
  productTitle: string;
  currentValue: string;
  proposedValue: string;
  reasoning: string;
};

export type ShopifyWriteClient = {
  updateProductTitle(shopifyProductId: string, title: string): Promise<{ id: string }>;
  updateVariantPrice(
    shopifyProductId: string,
    shopifyVariantId: string,
    price: string,
  ): Promise<{ id: string }>;
  archiveProduct(shopifyProductId: string): Promise<{ id: string }>;
};

export type ApprovalRepository = {
  getProposal(id: string): Promise<StoredProposal | null>;
  markProposal(
    id: string,
    patch: {
      status: "pending" | "approved" | "rejected";
      decidedAt?: Date | null;
      decidedBy?: string | null;
      shopifyWriteId?: string | null;
      error?: string | null;
    },
  ): Promise<void>;
  setVariantPrice(variantId: string, price: number): Promise<void>;
  setProductTitle(productId: string, title: string): Promise<void>;
  archiveProduct(productId: string): Promise<void>;
  addChange(entry: {
    storeId: string;
    source: string;
    title: string;
    description: string;
    occurredAt: Date;
  }): Promise<void>;
};

function changeCopy(proposal: StoredProposal): { title: string; description: string } {
  if (proposal.type === "price") {
    return {
      title: `Price approved for ${proposal.productTitle}`,
      description: `Variant price moved from ${proposal.currentValue} to ${proposal.proposedValue} after owner approval. ${proposal.reasoning}`,
    };
  }
  if (proposal.type === "title") {
    return {
      title: `Title approved for ${proposal.productTitle}`,
      description: `Title changed from “${proposal.currentValue}” to “${proposal.proposedValue}” after owner approval.`,
    };
  }
  return {
    title: `Archived ${proposal.productTitle}`,
    description: "Zombie removal approved. The product was archived in Shopify and recorded on the CVR log.",
  };
}

export async function decideProposal(
  repo: ApprovalRepository,
  shopify: ShopifyWriteClient,
  input: { id: string; action: "approve" | "reject"; actor: string; now?: Date },
): Promise<{ ok: true; status: number; shopifyWriteId?: string } | { ok: false; status: number; error: string }> {
  const proposal = await repo.getProposal(input.id);
  if (!proposal) return { ok: false, status: 404, error: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, status: 409, error: "That proposal is already decided" };
  }
  const now = input.now ?? new Date();
  if (input.action === "reject") {
    await repo.markProposal(proposal.id, {
      status: "rejected",
      decidedAt: now,
      decidedBy: input.actor,
      error: null,
    });
    return { ok: true, status: 200 };
  }
  if (input.action !== "approve") return { ok: false, status: 400, error: "Unknown action" };

  try {
    let writeId = "";
    if (proposal.type === "price") {
      if (!proposal.variantId || !proposal.shopifyVariantId) {
        throw new Error("Price proposal is missing a variant");
      }
      const written = await shopify.updateVariantPrice(
        proposal.shopifyProductId,
        proposal.shopifyVariantId,
        proposal.proposedValue,
      );
      writeId = written.id;
      await repo.setVariantPrice(proposal.variantId, Number(proposal.proposedValue));
    } else if (proposal.type === "title") {
      const written = await shopify.updateProductTitle(
        proposal.shopifyProductId,
        proposal.proposedValue,
      );
      writeId = written.id;
      await repo.setProductTitle(proposal.productId, proposal.proposedValue);
    } else if (proposal.type === "zombie") {
      const written = await shopify.archiveProduct(proposal.shopifyProductId);
      writeId = written.id;
      await repo.archiveProduct(proposal.productId);
    } else {
      throw new Error("Unknown proposal type");
    }
    await repo.markProposal(proposal.id, {
      status: "approved",
      decidedAt: now,
      decidedBy: input.actor,
      shopifyWriteId: writeId,
      error: null,
    });
    const copy = changeCopy(proposal);
    await repo.addChange({
      storeId: proposal.storeId,
      source: "approval",
      title: copy.title,
      description: copy.description,
      occurredAt: now,
    });
    return { ok: true, status: 200, shopifyWriteId: writeId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Shopify write failed";
    await repo.markProposal(proposal.id, { status: "pending", error: message });
    const status = error instanceof IntegrationError && error.code === "not_connected" ? 409 : 502;
    return { ok: false, status, error: message };
  }
}

/**
 * Approval queues the change for Build instead of writing to Shopify.
 * Build applies it (after Adsy checks live price/compare-at changes) and marks it applied.
 */
export function queueDecision(
  proposal: { status: string; payload?: unknown; proposedValue: string; type: string } | null,
  input: { action: "approve" | "reject"; option?: number; now?: Date },
):
  | { ok: true; patch: { status: string; decidedAt: Date; decidedBy: string; proposedValue?: string; error: null } }
  | { ok: false; status: number; error: string } {
  if (!proposal) return { ok: false, status: 404, error: "Proposal not found" };
  if (proposal.status !== "pending") return { ok: false, status: 409, error: "That proposal is already decided" };
  const now = input.now ?? new Date();
  if (input.action === "reject") {
    return { ok: true, patch: { status: "rejected", decidedAt: now, decidedBy: "owner", error: null } };
  }
  let proposedValue: string | undefined;
  if (proposal.type === "title" && input.option != null) {
    const options = ((proposal.payload ?? {}) as { options?: { title: string }[] }).options ?? [];
    const chosen = options[input.option];
    if (!chosen) return { ok: false, status: 400, error: "That title option does not exist" };
    proposedValue = chosen.title;
  }
  return {
    ok: true,
    patch: { status: "approved", decidedAt: now, decidedBy: "owner", ...(proposedValue ? { proposedValue } : {}), error: null },
  };
}
