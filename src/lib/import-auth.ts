import { timingSafeEqual } from "crypto";
import { env } from "@/lib/env";

/** Bearer token for machine import endpoints. IMPORT_TOKEN, or CRON_SECRET if that is not set. */
export function importSecret(): string | undefined {
  return env("IMPORT_TOKEN") ?? env("CRON_SECRET");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function authorizeImport(request: Request): Response | null {
  const expected = importSecret();
  const header = request.headers.get("authorization") ?? "";
  const provided = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!expected || !provided || !safeEqual(provided, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
