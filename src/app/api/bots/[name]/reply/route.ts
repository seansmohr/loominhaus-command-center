import { authorizeBearer, recordBotReply } from "@/lib/bots";
import { botEnvNames } from "@/lib/bots";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

export async function POST(request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const bot = await prisma.bot.findUnique({ where: { key: name } });
  if (!bot) return Response.json({ error: "Unknown bot" }, { status: 404 });
  const secret = bot.secret || env(botEnvNames(bot.key).secret) || "";
  if (!authorizeBearer(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { conversation_id?: string; message?: string };
  const result = await recordBotReply(
    {
      async conversationExists(id) {
        const row = await prisma.conversation.findFirst({ where: { id, botId: bot.id } });
        return Boolean(row);
      },
      async addMessage(message) {
        const created = await prisma.message.create({
          data: {
            conversationId: message.conversationId,
            role: message.role,
            body: message.body,
            status: message.status,
          },
        });
        return {
          id: created.id,
          conversationId: created.conversationId,
          role: message.role,
          body: created.body,
          status: created.status,
        };
      },
    },
    { conversationId: body.conversation_id ?? "", message: body.message ?? "" },
  );
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.message.id });
}
