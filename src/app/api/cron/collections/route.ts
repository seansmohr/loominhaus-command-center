import { env } from "@/lib/env";
import { runCollectionSort } from "@/lib/collection-sort";

export async function GET(request: Request) {
  const secret = env("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runCollectionSort("manual");
  return Response.json({
    ok: result.ok,
    at: result.at,
    trigger: result.trigger,
    skipped: result.skipped ?? null,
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
}
