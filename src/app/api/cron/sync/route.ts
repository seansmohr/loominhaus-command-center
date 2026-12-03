import { env } from "@/lib/env";
import { runSync } from "@/lib/sync";

export async function GET(request: Request) {
  const secret = env("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return Response.json(await runSync("cron"));
}
