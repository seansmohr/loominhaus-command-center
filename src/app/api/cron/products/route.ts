import { env } from "@/lib/env";
import { runDailySnapshot } from "@/lib/product-snapshot";

export async function GET(request: Request) {
  const secret = env("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const snapshot = await runDailySnapshot("daily");
  return Response.json({ ok: true, at: snapshot?.at ?? null, recommendations: snapshot?.rows.length ?? 0 });
}
