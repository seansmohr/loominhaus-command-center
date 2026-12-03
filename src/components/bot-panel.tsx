"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Bot = { key: string; name: string; description: string; connected: boolean };
type Msg = { id: string; role: string; body: string; status: string; createdAt: string };
type Thread = { id: string; title: string; messages: Msg[] };

export function BotPanel() {
  const [bots, setBots] = useState<Bot[]>([]);
  const [active, setActive] = useState("analyst");
  const [threads, setThreads] = useState<Thread[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function load() {
    const response = await fetch("/api/bots/inbox");
    if (!response.ok) return;
    const body = await response.json();
    setBots(body.bots);
    const bot = body.bots.find((item: Bot) => item.key === active) ?? body.bots[0];
    setThreads(bot?.threads ?? []);
  }

  useEffect(() => {
    let stop = false;
    const tick = () => {
      if (!stop) load().catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [active]);

  async function send() {
    const message = draft.trim();
    if (!message) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/bots/${active}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, conversationId: threads[0]?.id }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not send");
      setDraft("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send");
    } finally {
      setSending(false);
    }
  }

  const bot = bots.find((item) => item.key === active);
  const messages = threads[0]?.messages ?? [];

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="border-b border-border px-3 py-3">
        <p className="text-sm font-medium">Assistants</p>
        <p className="text-xs text-muted-foreground">Message a bot. Replies land in the same thread.</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {bots.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setActive(item.key)}
              className={`rounded-full px-2 py-1 text-xs ${item.key === active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {bot && !bot.connected && bot.key !== "analyst" ? (
          <p className="rounded-lg bg-muted px-2 py-2 text-xs text-muted-foreground">
            {bot.name} has no webhook yet. The message is stored, and delivery stays not connected until BOT_{bot.key.replace(/-/g, "_").toUpperCase()}_WEBHOOK_URL is set.
          </p>
        ) : null}
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {bot?.description ?? "Pick an assistant."} Try “How is ROAS trending?” on Analyst.
          </p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className={`rounded-lg px-2 py-2 text-sm ${message.role === "dashboard" ? "bg-primary/15" : "bg-muted"}`}>
              <p className="text-[10px] tracking-wide text-muted-foreground uppercase">
                {message.role} · {message.status}
              </p>
              <p className="mt-1 whitespace-pre-wrap">{message.body}</p>
            </div>
          ))
        )}
      </div>
      <div className="border-t border-border p-3">
        {error ? <p className="mb-2 text-xs text-destructive">{error}</p> : null}
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Message ${bot?.name ?? "a bot"}`}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <Button className="mt-2 w-full" onClick={() => void send()} disabled={sending}>
          {sending ? "Sending" : "Send"}
        </Button>
      </div>
    </div>
  );
}
