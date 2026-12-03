import { requireOwner } from "@/lib/guard";
import { runSync } from "@/lib/sync";

export async function POST() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const result = await runSync("manual");
  return Response.json(result);
}
