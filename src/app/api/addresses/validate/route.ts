import { heuristicAddress, validateWithGoogle } from "@/lib/address";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { requireOwner } from "@/lib/guard";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json().catch(() => ({}))) as { orderName?: string };
  const order = await prisma.order.findFirst({ where: { name: body.orderName ?? "" } });
  if (!order) return Response.json({ error: "Order not found" }, { status: 404 });
  const address = {
    address1: order.address1,
    address2: order.address2,
    city: order.city,
    province: order.province,
    zip: order.zip,
    country: order.country,
  };
  const key = env("GOOGLE_MAPS_API_KEY");
  const verdict = key ? await validateWithGoogle(address, key) : heuristicAddress(address);
  await prisma.order.update({
    where: { id: order.id },
    data: { addressStatus: verdict.status, addressMessage: verdict.message, addressSource: verdict.source },
  });
  return Response.json(verdict);
}
