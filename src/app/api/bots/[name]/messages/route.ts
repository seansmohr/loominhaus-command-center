import { answerFromData } from "@/lib/analyst";
import { botEnvNames, postToBot } from "@/lib/bots";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { requireOwner } from "@/lib/guard";
import { analystContext } from "@/lib/queries";

export async function POST(request: Request, context: { params: Promise<{ name: string }> }) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const { name } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { message?: string; conversationId?: string };
  const message = body.message?.trim();
  if (!message) return Response.json({ error: "Message is required" }, { status: 400 });
  const bot = await prisma.bot.findUnique({ where: { key: name } });
  if (!bot || !bot.enabled) return Response.json({ error: "Unknown bot" }, { status: 404 });

  const conversation = body.conversationId
    ? await prisma.conversation.findFirst({ where: { id: body.conversationId, botId: bot.id } })
    : await prisma.conversation.findFirst({ where: { botId: bot.id }, orderBy: { createdAt: "desc" } });
  const thread =
    conversation ??
    (await prisma.conversation.create({
      data: { botId: bot.id, title: message.slice(0, 80) },
    }));

  const names = botEnvNames(bot.key);
  const webhookUrl = bot.webhookUrl || env(names.url) || "";
  const secret = bot.secret || env(names.secret) || "";
  const connected = Boolean(webhookUrl && secret);
  await prisma.message.create({
    data: {
      conversationId: thread.id,
      role: "dashboard",
      body: message,
      status: connected ? "queued" : bot.key === "analyst" ? "sent" : "not_connected",
    },
  });

  if (connected) {
    const origin = env("APP_BASE_URL") || new URL(request.url).origin;
    try {
      const result = await postToBot({
        webhookUrl,
        secret,
        payload: {
          conversation_id: thread.id,
          message,
          from: "dashboard",
          reply_url: `${origin}/api/bots/${bot.key}/reply`,
        },
      });
      await prisma.message.updateMany({
        where: { conversationId: thread.id, role: "dashboard", body: message },
        data: { status: result.ok ? "sent" : "failed" },
      });
      if (!result.ok) {
        await prisma.message.create({
          data: {
            conversationId: thread.id,
            role: "system",
            body: `Webhook returned HTTP ${result.status}. Nothing was invented in its place.`,
            status: "failed",
          },
        });
      }
    } catch (error) {
      await prisma.message.create({
        data: {
          conversationId: thread.id,
          role: "system",
          body: error instanceof Error ? error.message : "Webhook request failed",
          status: "failed",
        },
      });
    }
  } else if (bot.key === "analyst") {
    const answer = answerFromData(message, await analystContext());
    await prisma.message.create({
      data: { conversationId: thread.id, role: "bot", body: answer, status: "received" },
    });
  }

  return Response.json({ ok: true, conversationId: thread.id });
}
