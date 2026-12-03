import { createHmac } from "crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/bots";

export async function POST(request: Request) {
  const secret = env("SHOPIFY_WEBHOOK_SECRET");
  if (!secret) return Response.json({ error: "Webhook secret is not configured" }, { status: 401 });
  const raw = await request.text();
  const digest = createHmac("sha256", secret).update(raw).digest("base64");
  const header = request.headers.get("x-shopify-hmac-sha256");
  if (!header || !safeEqual(digest, header)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  const topic = request.headers.get("x-shopify-topic") ?? "shopify";
  const payload = JSON.parse(raw) as { title?: string; name?: string; id?: number };
  const store = await prisma.store.findFirst();
  if (store) {
    await prisma.changeLog.create({
      data: {
        storeId: store.id,
        source: "shopify_webhook",
        title: `${topic}: ${payload.title || payload.name || payload.id || "update"}`,
        description: `Shopify sent ${topic}. The payload was recorded on the CVR log.`,
        occurredAt: new Date(),
      },
    });
  }
  return Response.json({ ok: true });
}
