import { prisma, prismaTokenCache } from "@/lib/db";
import { env, googleAdsConfigFromEnv, isDemoMode } from "@/lib/env";
import { IntegrationError } from "@/lib/errors";
import {
  EXPLORER_DAILY_OPERATION_LIMIT,
  getGoogleAdsAccessToken,
  googleAdsAuthMode,
  googleAdsKeywordIdeas,
  quotaAllows,
} from "@/lib/google-ads-core";
import { requireOwner } from "@/lib/guard";

export async function POST() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  if (isDemoMode()) {
    return Response.json(
      { error: "Demo mode does not call Keyword Planner. The volumes on this page are seeded and labeled demo." },
      { status: 409 },
    );
  }
  const config = googleAdsConfigFromEnv();
  if (googleAdsAuthMode(config) === "unconfigured") {
    return Response.json(
      { error: "Google Ads is not connected. Keyword Planner uses the service account or the OAuth refresh-token fallback." },
      { status: 409 },
    );
  }
  const today = new Date().toISOString().slice(0, 10);
  const quotaRow = await prisma.setting.findUnique({ where: { key: "googleAdsQuota" } });
  const quota = (quotaRow?.value ?? {}) as { date?: string; operations?: number };
  const used = quota.date === today ? Number(quota.operations ?? 0) : 0;
  if (!quotaAllows(used, 1)) {
    return Response.json(
      { error: `Explorer quota reached (${used} / ${EXPLORER_DAILY_OPERATION_LIMIT}).` },
      { status: 429 },
    );
  }
  try {
    const token = await getGoogleAdsAccessToken({ config, cache: prismaTokenCache() });
    const seeds = (await prisma.keywordVolume.findMany({ take: 20 })).map((row) => row.keyword);
    const ideas = await googleAdsKeywordIdeas({
      customerId: config.customerId as string,
      loginCustomerId: config.loginCustomerId,
      accessToken: token.accessToken,
      keywords: seeds.length ? seeds : ["brass pendant light", "kitchen island pendant"],
      apiVersion: config.apiVersion,
    });
    await prisma.keywordVolume.deleteMany({ where: { source: "google_ads" } });
    if (ideas.ideas.length) {
      await prisma.keywordVolume.createMany({
        data: ideas.ideas.map((idea) => ({ ...idea, source: "google_ads" })),
      });
    }
    await prisma.setting.upsert({
      where: { key: "googleAdsQuota" },
      create: { key: "googleAdsQuota", value: { date: today, operations: used + ideas.operations } },
      update: { value: { date: today, operations: used + ideas.operations } },
    });
    return Response.json({ ok: true, count: ideas.ideas.length, operations: ideas.operations });
  } catch (error) {
    const message = error instanceof IntegrationError ? error.message : "Keyword Planner failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
