import { prisma, prismaTokenCache } from "@/lib/db";
import { googleAdsConfigFromEnv, isDemoMode } from "@/lib/env";
import {
  EXPLORER_DAILY_OPERATION_LIMIT,
  getGoogleAdsAccessToken,
  googleAdsAuthMode,
  googleAdsKeywordIdeas,
  quotaAllows,
} from "@/lib/google-ads-core";
import { getTitleSettings } from "@/lib/product-rules-run";
import {
  buildTitleOptions,
  candidatePhrases,
  handlesFromCollectionHtml,
  titleFromHandle,
  type KeywordRow,
} from "@/lib/title-rename";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export type CompetitorCache = {
  at: string;
  stores: { domain: string; titles: string[]; error?: string }[];
};

async function get(url: string, accept: string): Promise<Response> {
  return fetch(url, {
    headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en-US,en;q=0.9" },
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
  });
}

export async function fetchCompetitorBestSellers(domain: string, limit = 48): Promise<{ domain: string; titles: string[]; error?: string }> {
  try {
    const page = await get(`https://www.${domain}/collections/all?sort_by=best-selling`, "text/html");
    if (!page.ok) return { domain, titles: [], error: `HTTP ${page.status}` };
    const handles = handlesFromCollectionHtml(await page.text()).slice(0, limit);
    const names = new Map<string, string>();
    try {
      const json = await get(`https://www.${domain}/products.json?limit=250`, "application/json");
      if (json.ok) {
        const data = (await json.json()) as { products?: { handle: string; title: string }[] };
        for (const p of data.products ?? []) names.set(p.handle.toLowerCase(), p.title);
      }
    } catch {
      // Titles fall back to the handle text.
    }
    return { domain, titles: handles.map((h) => names.get(h) ?? titleFromHandle(h)) };
  } catch (error) {
    return { domain, titles: [], error: error instanceof Error ? error.message : "fetch failed" };
  }
}

export async function getCompetitorTitles(force = false): Promise<CompetitorCache> {
  const settings = await getTitleSettings();
  const row = await prisma.setting.findUnique({ where: { key: "competitorTitles" } });
  const cached = row?.value as CompetitorCache | undefined;
  const sameList =
    cached && cached.stores.map((s) => s.domain).join(",") === settings.competitors.join(",");
  if (!force && cached && sameList && Date.now() - Date.parse(cached.at) < 24 * 3_600_000) return cached;
  const stores = await Promise.all(settings.competitors.map((domain) => fetchCompetitorBestSellers(domain)));
  const value: CompetitorCache = { at: new Date().toISOString(), stores };
  await prisma.setting.upsert({
    where: { key: "competitorTitles" },
    create: { key: "competitorTitles", value },
    update: { value },
  });
  return value;
}

export async function keywordRows(): Promise<KeywordRow[]> {
  const rows = await prisma.keywordVolume.findMany({ where: { source: { in: ["keyword_planner_csv", "keyword_planner_api"] } } });
  const map = new Map<string, KeywordRow>();
  for (const r of rows) {
    const k = r.keyword.toLowerCase().trim();
    const prev = map.get(k);
    if (!prev || prev.volume < r.avgMonthlySearches) map.set(k, { keyword: k, volume: r.avgMonthlySearches, competition: r.competition });
  }
  return [...map.values()].sort((a, b) => b.volume - a.volume);
}

/** Look up volumes for phrases without one through Keyword Planner (one operation, up to 20 seeds). Never throws. */
async function fillVolumes(phrases: string[]): Promise<string> {
  if (!phrases.length || isDemoMode()) return "";
  const config = googleAdsConfigFromEnv();
  if (googleAdsAuthMode(config) === "unconfigured") return "Google Ads is not connected, so Keyword Planner volumes come only from the uploaded export.";
  const today = new Date().toISOString().slice(0, 10);
  const quotaRow = await prisma.setting.findUnique({ where: { key: "googleAdsQuota" } });
  const quota = (quotaRow?.value ?? {}) as { date?: string; operations?: number };
  const used = quota.date === today ? Number(quota.operations ?? 0) : 0;
  if (!quotaAllows(used, 1)) return `Explorer quota reached (${used} / ${EXPLORER_DAILY_OPERATION_LIMIT}).`;
  try {
    const token = await getGoogleAdsAccessToken({ config, cache: prismaTokenCache() });
    const ideas = await googleAdsKeywordIdeas({
      customerId: config.customerId as string,
      loginCustomerId: config.loginCustomerId,
      accessToken: token.accessToken,
      keywords: phrases.slice(0, 20),
      apiVersion: config.apiVersion,
    });
    await prisma.setting.upsert({
      where: { key: "googleAdsQuota" },
      create: { key: "googleAdsQuota", value: { date: today, operations: used + ideas.operations } },
      update: { value: { date: today, operations: used + ideas.operations } },
    });
    const keep = ideas.ideas.filter((i) => i.avgMonthlySearches > 0);
    if (keep.length) {
      await prisma.keywordVolume.deleteMany({ where: { source: "keyword_planner_api", keyword: { in: keep.map((i) => i.keyword) } } });
      await prisma.keywordVolume.createMany({ data: keep.map((i) => ({ ...i, source: "keyword_planner_api" })) });
    }
    return `Keyword Planner API returned ${keep.length} volumes.`;
  } catch (error) {
    return `Keyword Planner API unavailable: ${error instanceof Error ? error.message.slice(0, 200) : "error"}. Upload a Keyword Planner export instead.`;
  }
}

export async function runTitleRename(input: { tag: string; refreshCompetitors?: boolean }) {
  const settings = await getTitleSettings();
  const all = await prisma.product.findMany({ orderBy: { title: "asc" } });
  const tag = input.tag.trim();
  const selected = all.filter((p) => p.tags.some((t) => t.toLowerCase() === tag.toLowerCase()));
  const competitors = await getCompetitorTitles(Boolean(input.refreshCompetitors));
  const usable = competitors.stores.filter((s) => s.titles.length);
  let keywords = await keywordRows();
  const missing = new Set<string>();
  for (const p of selected) {
    for (const c of candidatePhrases(p, keywords, usable).slice(0, 6)) if (c.volume == null) missing.add(c.phrase);
  }
  const volumeNote = await fillVolumes([...missing]);
  keywords = await keywordRows();
  const storeTitles = all.map((p) => p.title);
  let created = 0;
  let updated = 0;
  const results: { title: string; options: number }[] = [];
  for (const product of selected) {
    const options = buildTitleOptions(product, candidatePhrases(product, keywords, usable), {
      template: settings.template,
      maxWords: settings.maxWords,
      storeTitles,
      competitorStores: usable.length,
    });
    results.push({ title: product.title, options: options.length });
    if (!options.length) continue;
    const payload = { options, tag, keywordsUsed: keywords.length, competitorStores: usable.map((s) => s.domain) };
    const reasoning = `${options.length} options ranked by keyword search volume. ${options[0].reasoning}`;
    const pending = await prisma.proposal.findFirst({ where: { productId: product.id, type: "title", status: "pending" } });
    if (pending) {
      await prisma.proposal.update({
        where: { id: pending.id },
        data: { proposedValue: options[0].title, reasoning, payload, currentValue: product.title, productTitle: product.title },
      });
      updated += 1;
    } else {
      await prisma.proposal.create({
        data: {
          storeId: product.storeId,
          type: "title",
          rule: "title_rename",
          productId: product.id,
          shopifyProductId: product.shopifyProductId,
          productTitle: product.title,
          currentValue: product.title,
          proposedValue: options[0].title,
          reasoning,
          payload,
        },
      });
      created += 1;
    }
  }
  const summary = {
    at: new Date().toISOString(),
    tag,
    products: selected.length,
    created,
    updated,
    keywords: keywords.length,
    competitors: competitors.stores.map((s) => ({ domain: s.domain, titles: s.titles.length, error: s.error ?? null })),
    volumeNote,
    results,
  };
  await prisma.setting.upsert({
    where: { key: "titleRenameLastRun" },
    create: { key: "titleRenameLastRun", value: summary },
    update: { value: summary },
  });
  return summary;
}
