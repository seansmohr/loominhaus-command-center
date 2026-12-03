import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";
import { mergeSettings } from "@/lib/settings";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = await request.json();
  const settings = mergeSettings(body);
  await prisma.setting.upsert({
    where: { key: "thresholds" },
    create: { key: "thresholds", value: settings },
    update: { value: settings },
  });
  return Response.json({ ok: true, settings });
}
