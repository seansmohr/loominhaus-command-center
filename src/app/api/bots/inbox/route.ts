import { botEnvNames } from "@/lib/bots";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { requireOwner } from "@/lib/guard";

export async function GET() {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const bots = await prisma.bot.findMany({
    orderBy: { name: "asc" },
    include: {
      conversations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: { messages: { orderBy: { createdAt: "asc" } } },
      },
    },
  });
  return Response.json({
    bots: bots.map((bot) => {
      const names = botEnvNames(bot.key);
      const webhook = bot.webhookUrl || env(names.url) || "";
      return {
        key: bot.key,
        name: bot.name,
        description: bot.description,
        connected: Boolean(webhook && (bot.secret || env(names.secret))),
        threads: bot.conversations.map((conversation) => ({
          id: conversation.id,
          title: conversation.title,
          messages: conversation.messages.map((message) => ({
            id: message.id,
            role: message.role,
            body: message.body,
            status: message.status,
            createdAt: message.createdAt.toISOString(),
          })),
        })),
      };
    }),
  });
}
