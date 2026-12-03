import { createHmac, timingSafeEqual } from "crypto";

export const SIGNATURE_HEADER = "x-loominhaus-signature";

export type OutboundBotPayload = {
  conversation_id: string;
  message: string;
  from: "dashboard";
  reply_url: string;
};

export function botEnvNames(key: string): { url: string; secret: string } {
  const name = key.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
  return { url: `BOT_${name}_WEBHOOK_URL`, secret: `BOT_${name}_SECRET` };
}

export function signPayload(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifySignature(body: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return safeEqual(header.trim(), signPayload(body, secret));
}

export function authorizeBearer(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  const match = header.match(/^Bearer\s+(\S+)\s*$/i);
  if (!match) return false;
  return safeEqual(match[1], secret);
}

type FetchLike = typeof fetch;

export async function postToBot(options: {
  webhookUrl: string;
  secret: string;
  payload: OutboundBotPayload;
  fetchImpl?: FetchLike;
}): Promise<{ ok: boolean; status: number; signature: string }> {
  const body = JSON.stringify(options.payload);
  const signature = signPayload(body, options.secret);
  const response = await (options.fetchImpl ?? fetch)(options.webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Loominhaus-Signature": signature,
      [SIGNATURE_HEADER]: signature,
    },
    body,
  });
  return { ok: response.ok, status: response.status, signature };
}

export type BotMessageRecord = {
  id: string;
  conversationId: string;
  role: "dashboard" | "bot" | "system";
  body: string;
  status: string;
};

export type BotReplyStore = {
  conversationExists(id: string): Promise<boolean>;
  addMessage(message: Omit<BotMessageRecord, "id"> & { id?: string }): Promise<BotMessageRecord>;
};

export async function recordBotReply(
  store: BotReplyStore,
  input: { conversationId: string; message: string },
): Promise<{ ok: true; message: BotMessageRecord } | { ok: false; status: number; error: string }> {
  if (!input.conversationId || !input.message?.trim()) {
    return { ok: false, status: 400, error: "conversation_id and message are required" };
  }
  const exists = await store.conversationExists(input.conversationId);
  if (!exists) return { ok: false, status: 404, error: "Conversation not found" };
  const message = await store.addMessage({
    conversationId: input.conversationId,
    role: "bot",
    body: input.message.trim(),
    status: "received",
  });
  return { ok: true, message };
}
