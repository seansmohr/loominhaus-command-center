import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";
import { mergeRules, mergeTitleSettings } from "@/lib/rule-settings";
import { getTitleSettings } from "@/lib/product-rules-run";

/** Admin: competitor list + Romas template (titleRename) and the daily rule thresholds (productRules). */
export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json().catch(() => ({}))) as {
    competitors?: string | string[];
    template?: string;
    maxWords?: number;
    rules?: Record<string, unknown>;
  };
  if (body.competitors != null || body.template != null || body.maxWords != null) {
    const current = await getTitleSettings();
    const list = body.competitors == null
      ? current.competitors
      : Array.isArray(body.competitors)
      ? body.competitors
      : String(body.competitors ?? "").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    const value = mergeTitleSettings({
      competitors: list,
      template: body.template ?? current.template,
      maxWords: body.maxWords ?? current.maxWords,
    });
    await prisma.setting.upsert({ where: { key: "titleRename" }, create: { key: "titleRename", value }, update: { value } });
  }
  if (body.rules) {
    const value = mergeRules(body.rules);
    await prisma.setting.upsert({ where: { key: "productRules" }, create: { key: "productRules", value }, update: { value } });
  }
  return Response.json({ ok: true });
}
