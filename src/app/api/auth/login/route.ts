import { checkOwnerPassword, startOwnerSession } from "@/lib/auth";
import { env } from "@/lib/env";

export async function POST(request: Request) {
  if (!env("OWNER_PASSWORD") || !env("SESSION_SECRET")) {
    return Response.json({ error: "OWNER_PASSWORD and SESSION_SECRET must be set" }, { status: 500 });
  }
  const body = (await request.json().catch(() => ({}))) as { password?: string };
  const ok = await checkOwnerPassword(body.password ?? "");
  if (!ok) return Response.json({ error: "Wrong password" }, { status: 401 });
  await startOwnerSession();
  return Response.json({ ok: true });
}
