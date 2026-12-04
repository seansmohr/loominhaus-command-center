import { IntegrationError } from "@/lib/errors";
import { adTagFor, type AdTag } from "@/lib/product-tags";
import { getRuleSettings, loadRuleInputs } from "@/lib/product-rules-run";
import { sellingPriceOf } from "@/lib/product-rules";
import { prisma } from "@/lib/db";
import { getShopifyClient, listShopifyAccessScopes } from "@/lib/shopify";
import type { ShopifyWriteClient } from "@/lib/approvals";
import { SHOPIFY_REQUIRED_SCOPES } from "@/lib/shopify-auth";
import { isDemoMode } from "@/lib/env";
import { ARCHIVE_SHOP, MISSING_WRITE_PRODUCTS, canArchiveTag, type ArchivableTag } from "@/lib/archive-copy";

export { ARCHIVE_SHOP, ARCHIVABLE_TAGS, MISSING_WRITE_PRODUCTS, archiveConfirmCopy, canArchiveTag, type ArchivableTag } from "@/lib/archive-copy";

export type ArchiveDeps = {
  load: (productId: string) => Promise<{
    id: string;
    storeId: string;
    title: string;
    status: string;
    shopifyProductId: string;
    tag: AdTag | null;
    reason: string | null;
  } | null>;
  scopes: () => Promise<string[]>;
  shopify: Pick<ShopifyWriteClient, "archiveProduct">;
  setStatus: (productId: string, status: "ARCHIVED") => Promise<void>;
  addChange: (entry: {
    storeId: string;
    source: string;
    title: string;
    description: string;
    occurredAt: Date;
  }) => Promise<void>;
  now?: Date;
  /** When true, checks tag and scope but does not call Shopify or write the log. */
  dryRun?: boolean;
};

export type ArchiveResult =
  | { ok: true; status: number; title: string; tag: ArchivableTag; reason: string; shopifyWriteId?: string; dryRun?: boolean }
  | { ok: false; status: number; error: string };

export async function archiveTaggedProduct(deps: ArchiveDeps, productId: string): Promise<ArchiveResult> {
  const row = await deps.load(productId);
  if (!row) return { ok: false, status: 404, error: "Product not found" };
  if (!canArchiveTag(row.tag) || !row.reason) {
    return { ok: false, status: 409, error: "Only products tagged REMOVE or ZOMBIE can be archived from the Ads page." };
  }
  if (row.status.toUpperCase() === "ARCHIVED") {
    return { ok: false, status: 409, error: `${row.title} is already archived.` };
  }
  const granted = await deps.scopes();
  if (!granted.includes("write_products")) {
    return { ok: false, status: 403, error: MISSING_WRITE_PRODUCTS };
  }
  if (deps.dryRun) {
    return { ok: true, status: 200, title: row.title, tag: row.tag, reason: row.reason, dryRun: true };
  }
  try {
    const written = await deps.shopify.archiveProduct(row.shopifyProductId);
    const now = deps.now ?? new Date();
    await deps.setStatus(row.id, "ARCHIVED");
    await deps.addChange({
      storeId: row.storeId,
      source: "ads_archive",
      title: `Archived ${row.title}`,
      description: `Product id ${row.id}, Shopify ${row.shopifyProductId}. Tag ${row.tag}. ${row.reason}. Archived from the Ads page on ${ARCHIVE_SHOP}.`,
      occurredAt: now,
    });
    return { ok: true, status: 200, title: row.title, tag: row.tag, reason: row.reason, shopifyWriteId: written.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Shopify archive failed";
    const status = error instanceof IntegrationError && error.code === "not_connected" ? 409 : 502;
    return { ok: false, status, error: message };
  }
}

export async function loadArchiveTarget(productId: string) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: { variants: true },
  });
  if (!product) return null;
  const rules = await getRuleSettings();
  const { inputs } = await loadRuleInputs(product.storeId);
  const row = inputs.find((item) => item.product.id === product.id);
  const input = row?.input;
  const price = input ? sellingPriceOf(input.variants).min : null;
  const tag = input
    ? adTagFor(
        {
          status: input.status,
          spend: input.spend,
          sales: input.sales,
          netRevenue: input.netRevenue,
          price,
          adDays: row?.product.adDays ?? product.adDays,
        },
        rules,
      )
    : { tag: null, reason: null, action: null };
  return {
    id: product.id,
    storeId: product.storeId,
    title: product.title,
    status: product.status,
    shopifyProductId: product.shopifyProductId,
    tag: tag.tag,
    reason: tag.reason,
  };
}

export async function liveArchiveDeps(): Promise<ArchiveDeps> {
  const shopify = getShopifyClient();
  const mocked = isDemoMode() || process.env.SHOPIFY_MOCK === "true" || ("mode" in shopify && shopify.mode === "mock");
  return {
    load: loadArchiveTarget,
    scopes: async () => (mocked ? [...SHOPIFY_REQUIRED_SCOPES] : listShopifyAccessScopes()),
    shopify,
    setStatus: async (productId, status) => {
      await prisma.product.update({ where: { id: productId }, data: { status } });
    },
    addChange: async (entry) => {
      await prisma.changeLog.create({ data: entry });
    },
  };
}

