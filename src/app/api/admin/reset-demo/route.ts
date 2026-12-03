import { isDemoMode } from "@/lib/env";
import { requireOwner } from "@/lib/guard";
import { seedDemo } from "@/lib/seed";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  if (!isDemoMode()) {
    return Response.json({ error: "Reset is only available while DEMO_MODE is on" }, { status: 409 });
  }
  const body = (await request.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== "RESET") return Response.json({ error: "Confirmation required" }, { status: 400 });
  const result = await seedDemo({ force: true });
  return Response.json(result);
}
