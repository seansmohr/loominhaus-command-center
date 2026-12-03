import { requireOwner } from "@/lib/guard";
import { runTitleRename } from "@/lib/title-run";

export const maxDuration = 120;

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json().catch(() => ({}))) as { tag?: string; refreshCompetitors?: boolean };
  if (!body.tag?.trim()) return Response.json({ error: "Pick a product tag first." }, { status: 400 });
  return Response.json({ ok: true, ...(await runTitleRename({ tag: body.tag, refreshCompetitors: body.refreshCompetitors })) });
}
