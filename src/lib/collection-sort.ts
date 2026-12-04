import { prisma } from "@/lib/db";
import { isDemoMode, shopifyConfigFromEnv } from "@/lib/env";
import { IntegrationError } from "@/lib/errors";
import { shopifyAuthMode } from "@/lib/shopify-auth";
import { shopifyAdminGraphql } from "@/lib/shopify";

/** First names of the original-five SKUs. Nalu is archived and is not in this list. */
export const ORIGINAL_FIVE_FIRST_NAMES = ["Ambra", "Kova", "Sora", "Elara"] as const;

export type CollectionSortTrigger = "daily" | "after_compare_at" | "webhook" | "manual";

export type SortProduct = {
  id: string;
  title: string;
  handle: string;
  status: string;
  variants: { id?: string; price: string | null; compareAtPrice: string | null }[];
};

export type CollectionSortRow = {
  id: string;
  title: string;
  handle: string;
  type: "smart" | "custom" | "unknown";
  oldSortOrder: string;
  newSortOrder: string;
  discountedCount: number;
  discountedTitles: string[];
  moves: number;
  changed: boolean;
  error?: string;
};

export type CollectionSortResult = {
  ok: boolean;
  at: string;
  trigger: CollectionSortTrigger;
  skipped?: string;
  collections: CollectionSortRow[];
  changedCount: number;
};

const COLLECTIONS_QUERY = `query CollectionsWithProducts($first: Int!, $after: String) {
  collections(first: $first, after: $after, sortKey: TITLE) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      title
      handle
      sortOrder
      sources {
        __typename
        ... on CollectionConditionsSource {
          inclusion { conditions { __typename } }
        }
      }
      products(first: 100, sortKey: COLLECTION_DEFAULT) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          title
          handle
          status
          variants(first: 50) {
            nodes { id price compareAtPrice }
          }
        }
      }
    }
  }
}`;

const PRODUCTS_QUERY = `query CollectionProducts($id: ID!, $first: Int!, $after: String) {
  collection(id: $id) {
    products(first: $first, after: $after, sortKey: COLLECTION_DEFAULT) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        title
        handle
        status
        variants(first: 50) { nodes { id price compareAtPrice } }
      }
    }
  }
}`;

const UPDATE_SORT = `mutation SetManualSort($collection: CollectionUpdateInput!) {
  collectionUpdate(collection: $collection) {
    collection { id sortOrder }
    userErrors { field message }
  }
}`;

const REORDER = `mutation Reorder($id: ID!, $moves: [MoveInput!]!) {
  collectionReorderProducts(id: $id, moves: $moves) {
    job { id done }
    userErrors { field message }
  }
}`;

const JOB = `query Job($id: ID!) {
  job(id: $id) { id done }
}`;

export function firstName(title: string): string {
  return title.trim().split(/\s+/)[0] ?? title;
}

export function isOriginalFive(title: string): boolean {
  return (ORIGINAL_FIVE_FIRST_NAMES as readonly string[]).includes(firstName(title));
}

/** Highest compare-at discount across variants, or null if none are discounted. */
function variantList(product: SortProduct | { variants: SortProduct["variants"] | { nodes?: SortProduct["variants"] } }): SortProduct["variants"] {
  const raw = product.variants as SortProduct["variants"] | { nodes?: SortProduct["variants"] };
  return Array.isArray(raw) ? raw : (raw?.nodes ?? []);
}

export function discountPct(product: SortProduct): number | null {
  let best: number | null = null;
  for (const variant of variantList(product)) {
    const price = Number(variant.price ?? 0);
    const compare = variant.compareAtPrice == null ? null : Number(variant.compareAtPrice);
    if (compare == null || !(compare > price) || !(price > 0)) continue;
    const pct = ((compare - price) / compare) * 100;
    if (best == null || pct > best) best = pct;
  }
  return best;
}

export function isDiscountedActive(product: SortProduct): boolean {
  return product.status.toUpperCase() === "ACTIVE" && discountPct(product) != null;
}

/**
 * All discounted active products first (highest % off, then existing order),
 * including discounted original-four products.
 * Then other active products in their current order, with any remaining
 * (non-discounted) original-four at the end of that group.
 * Draft/archived stay last, in their current order.
 */
export function plannedOrder(products: SortProduct[]): SortProduct[] {
  const discounted: { product: SortProduct; index: number; pct: number }[] = [];
  const rest: { product: SortProduct; index: number }[] = [];
  const original: { product: SortProduct; index: number }[] = [];
  const leftover: { product: SortProduct; index: number }[] = [];
  products.forEach((product, index) => {
    if (product.status.toUpperCase() !== "ACTIVE") {
      leftover.push({ product, index });
      return;
    }
    const pct = discountPct(product);
    if (pct != null) {
      discounted.push({ product, index, pct });
      return;
    }
    if (isOriginalFive(product.title)) original.push({ product, index });
    else rest.push({ product, index });
  });
  discounted.sort((a, b) => b.pct - a.pct || a.index - b.index);
  rest.sort((a, b) => a.index - b.index);
  original.sort((a, b) => a.index - b.index);
  leftover.sort((a, b) => a.index - b.index);
  return [...discounted, ...rest, ...original, ...leftover].map((row) => row.product);
}

/** Only the products whose position changes, with newPosition as a zero-based UnsignedInt64 string. */
export function movesFor(currentIds: string[], desiredIds: string[]): { id: string; newPosition: string }[] {
  const working = [...currentIds];
  const moves: { id: string; newPosition: string }[] = [];
  desiredIds.forEach((id, index) => {
    const from = working.indexOf(id);
    if (from === -1) return;
    if (from !== index) {
      moves.push({ id, newPosition: String(index) });
      working.splice(from, 1);
      working.splice(index, 0, id);
    }
  });
  return moves;
}

type SourceNode = { __typename?: string; inclusion?: { conditions?: { __typename?: string }[] } };

export function collectionKind(sources: SourceNode[] | undefined): CollectionSortRow["type"] {
  const conditions = (sources ?? []).some(
    (source) => (source.inclusion?.conditions?.length ?? 0) > 0,
  );
  if (conditions) return "smart";
  if ((sources ?? []).length) return "custom";
  return "unknown";
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollJob(id: string, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const data = await shopifyAdminGraphql<{ job: { id: string; done: boolean } | null }>(JOB, { id });
    if (data.job?.done) return;
    await sleep(500);
  }
  throw new IntegrationError(`Collection reorder job ${id} did not finish in time`, "upstream");
}

type CollectionsPage = {
  collections: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
      id: string;
      title: string;
      handle: string;
      sortOrder: string;
      sources?: SourceNode[];
      products: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: SortProduct[];
      };
    }[];
  };
};

function normalizeProduct(product: { id: string; title: string; handle: string; status: string; variants: SortProduct["variants"] | { nodes: SortProduct["variants"] } }): SortProduct {
  const variants = Array.isArray(product.variants) ? product.variants : (product.variants?.nodes ?? []);
  return { id: product.id, title: product.title, handle: product.handle, status: product.status, variants };
}

async function loadCollections() {
  const collections: CollectionsPage["collections"]["nodes"] = [];
  let after: string | null = null;
  let hasNext = true;
  while (hasNext) {
    const data: CollectionsPage = await shopifyAdminGraphql<CollectionsPage>(COLLECTIONS_QUERY, {
      first: 100,
      after,
    });
    for (const collection of data.collections.nodes) {
      let products = collection.products.nodes.map(normalizeProduct);
      let productAfter = collection.products.pageInfo.hasNextPage ? collection.products.pageInfo.endCursor : null;
      while (productAfter) {
        const page = await shopifyAdminGraphql<{
          collection: { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: SortProduct[] } } | null;
        }>(PRODUCTS_QUERY, { id: collection.id, first: 100, after: productAfter });
        const conn = page.collection?.products;
        if (!conn) break;
        products = products.concat(conn.nodes.map(normalizeProduct));
        productAfter = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
      }
      collections.push({ ...collection, products: { ...collection.products, nodes: products } });
    }
    hasNext = data.collections.pageInfo.hasNextPage;
    after = data.collections.pageInfo.endCursor;
  }
  return collections;
}

async function logChange(result: CollectionSortResult) {
  const store = await prisma.store.findFirst();
  if (!store) return;
  const changed = result.collections.filter((row) => row.changed);
  const parts = result.collections.map((row) => {
    const disc = row.discountedCount ? `${row.discountedCount} discounted` : "0 discounted";
    return `${row.title} (was ${row.oldSortOrder}, ${disc}${row.changed ? `, ${row.moves} moves` : ", already in order"}${row.error ? `, error: ${row.error}` : ""})`;
  });
  await prisma.changeLog.create({
    data: {
      storeId: store.id,
      source: "collection_sort",
      title: result.ok
        ? `Collection sort: discounted products first (${changed.length} of ${result.collections.length} updated)`
        : `Collection sort: failed (${result.trigger})`,
      description: result.skipped
        ? result.skipped
        : `Trigger: ${result.trigger}. ${parts.join(". ") || "No collections."}`,
      occurredAt: new Date(result.at),
    },
  });
}

export async function runCollectionSort(trigger: CollectionSortTrigger): Promise<CollectionSortResult> {
  const at = new Date().toISOString();
  if (isDemoMode() || process.env.SHOPIFY_MOCK === "true") {
    const result: CollectionSortResult = {
      ok: true,
      at,
      trigger,
      skipped: "Skipped in demo/mock mode; no live collection writes.",
      collections: [],
      changedCount: 0,
    };
    await logChange(result).catch((error) => console.error("Collection sort log failed", error));
    return result;
  }
  if (shopifyAuthMode(shopifyConfigFromEnv()) === "unconfigured") {
    return {
      ok: false,
      at,
      trigger,
      skipped: "Shopify is not connected.",
      collections: [],
      changedCount: 0,
    };
  }

  const loaded = await loadCollections();
  const rows: CollectionSortRow[] = [];
  for (const collection of loaded) {
    const row: CollectionSortRow = {
      id: collection.id,
      title: collection.title,
      handle: collection.handle,
      type: collectionKind(collection.sources),
      oldSortOrder: collection.sortOrder,
      newSortOrder: collection.sortOrder,
      discountedCount: collection.products.nodes.filter(isDiscountedActive).length,
      discountedTitles: collection.products.nodes.filter(isDiscountedActive).map((p) => p.title),
      moves: 0,
      changed: false,
    };
    try {
      if (collection.sortOrder !== "MANUAL") {
        const updated = await shopifyAdminGraphql<{
          collectionUpdate: { collection: { id: string; sortOrder: string } | null; userErrors: { field: string[] | null; message: string }[] };
        }>(UPDATE_SORT, { collection: { id: collection.id, sortOrder: "MANUAL" } });
        const errors = updated.collectionUpdate.userErrors;
        if (errors.length) throw new IntegrationError(errors.map((e) => e.message).join("; "), "upstream");
        row.newSortOrder = updated.collectionUpdate.collection?.sortOrder ?? "MANUAL";
        row.changed = true;
      }
      const current = collection.products.nodes;
      const desired = plannedOrder(current);
      const moves = movesFor(
        current.map((p) => p.id),
        desired.map((p) => p.id),
      );
      row.moves = moves.length;
      if (moves.length) {
        const reordered = await shopifyAdminGraphql<{
          collectionReorderProducts: { job: { id: string; done: boolean } | null; userErrors: { field: string[] | null; message: string }[] };
        }>(REORDER, { id: collection.id, moves });
        const errors = reordered.collectionReorderProducts.userErrors;
        if (errors.length) throw new IntegrationError(errors.map((e) => e.message).join("; "), "upstream");
        const job = reordered.collectionReorderProducts.job;
        if (job && !job.done) await pollJob(job.id);
        row.changed = true;
        row.newSortOrder = "MANUAL";
      }
    } catch (error) {
      row.error = error instanceof Error ? error.message : String(error);
    }
    rows.push(row);
  }

  const result: CollectionSortResult = {
    ok: rows.every((row) => !row.error),
    at,
    trigger,
    collections: rows,
    changedCount: rows.filter((row) => row.changed).length,
  };
  console.info("Collection sort", {
    trigger: result.trigger,
    ok: result.ok,
    changed: result.changedCount,
    collections: result.collections.map((row) => ({
      title: row.title,
      oldSortOrder: row.oldSortOrder,
      discounted: row.discountedCount,
      moves: row.moves,
      changed: row.changed,
      error: row.error ?? null,
    })),
  });
  await logChange(result).catch((error) => console.error("Collection sort log failed", error));
  return result;
}

function startOfTodayPt(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const elapsed =
    ((pick("hour") * 60 + pick("minute")) * 60 + pick("second")) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - elapsed);
}

/** Run once if no collection_sort log exists for today's PT date (covers deploys and missed crons). */
export async function maybeRunCollectionSort() {
  const store = await prisma.store.findFirst();
  if (!store) return null;
  const existing = await prisma.changeLog.findFirst({
    where: { storeId: store.id, source: "collection_sort", occurredAt: { gte: startOfTodayPt() } },
  });
  if (existing) return null;
  return runCollectionSort("manual");
}

const globalForSort = globalThis as unknown as {
  loominCollectionSortTimer?: NodeJS.Timeout;
  loominCollectionSortBusy?: boolean;
};

/** Collapse bursts of product webhooks into one reorder. */
export function scheduleCollectionSort(trigger: CollectionSortTrigger, delayMs = 15_000) {
  if (globalForSort.loominCollectionSortTimer) clearTimeout(globalForSort.loominCollectionSortTimer);
  const timer = setTimeout(() => {
    if (globalForSort.loominCollectionSortBusy) {
      scheduleCollectionSort(trigger, delayMs);
      return;
    }
    globalForSort.loominCollectionSortBusy = true;
    runCollectionSort(trigger)
      .catch((error) => console.error("Collection sort failed", error))
      .finally(() => {
        globalForSort.loominCollectionSortBusy = false;
      });
  }, delayMs);
  timer.unref?.();
  globalForSort.loominCollectionSortTimer = timer;
}

export function webhookNeedsCollectionSort(
  topic: string,
  payload: {
    status?: string;
    published_at?: string | null;
    variants?: { price?: string | number | null; compare_at_price?: string | number | null }[];
  },
): boolean {
  const name = topic.toLowerCase();
  if (name === "products/create" || name === "products/publish") return true;
  if (name !== "products/update") return false;
  if ((payload.status ?? "").toLowerCase() !== "active") return false;
  const publishedAt = payload.published_at ? Date.parse(payload.published_at) : NaN;
  const recentlyPublished = Number.isFinite(publishedAt) && Date.now() - publishedAt < 10 * 60 * 1000;
  const discounted = (payload.variants ?? []).some((variant) => {
    const price = Number(variant.price ?? 0);
    const compare = variant.compare_at_price == null || variant.compare_at_price === "" ? null : Number(variant.compare_at_price);
    return compare != null && compare > price && price > 0;
  });
  return recentlyPublished || discounted;
}
