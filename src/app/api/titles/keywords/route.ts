import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";
import { parseKeywordPlannerExport } from "@/lib/title-rename";

/** Body: { text } with the decoded Keyword Planner export. Replaces the previous upload. */
export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json().catch(() => ({}))) as { text?: string; filename?: string };
  const rows = parseKeywordPlannerExport(body.text ?? "");
  if (!rows.length) {
    return Response.json(
      { error: "No keywords found. Export from Keyword Planner (Download keyword ideas, CSV) and upload that file." },
      { status: 400 },
    );
  }
  await prisma.keywordVolume.deleteMany({ where: { source: "keyword_planner_csv" } });
  await prisma.keywordVolume.createMany({
    data: rows.map((row) => ({
      keyword: row.keyword,
      avgMonthlySearches: row.volume,
      competition: row.competition ?? "",
      source: "keyword_planner_csv",
    })),
  });
  await prisma.setting.upsert({
    where: { key: "keywordPlannerUpload" },
    create: { key: "keywordPlannerUpload", value: { at: new Date().toISOString(), filename: body.filename ?? null, count: rows.length } },
    update: { value: { at: new Date().toISOString(), filename: body.filename ?? null, count: rows.length } },
  });
  return Response.json({ ok: true, count: rows.length, top: rows.slice(0, 5) });
}
