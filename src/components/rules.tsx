"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

async function send(url: string, body?: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

/** Approve queues the item for Build (no Shopify write). Dismiss closes it. */
export function QueueButtons({ id, option, approveLabel = "Approve" }: { id: string; option?: number; approveLabel?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function go(action: "approve" | "reject") {
    setPending(true);
    setError(null);
    try {
      await send(`/api/proposals/${id}`, { action, option });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={pending} onClick={() => void go("approve")}>{approveLabel}</Button>
      {option == null ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => void go("reject")}>Dismiss</Button>
      ) : null}
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </div>
  );
}

export function DismissButton({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <Button size="sm" variant="outline" onClick={() => send(`/api/proposals/${id}`, { action: "reject" }).then(() => router.refresh()).catch((e) => setError(e.message))}>
        Dismiss
      </Button>
      {error ? <span className="ml-2 text-xs text-destructive">{error}</span> : null}
    </span>
  );
}

export function RunButton({ url, label, body, busyLabel }: { url: string; label: string; body?: unknown; busyLabel?: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; error: string | null; done: string | null }>({ busy: false, error: null, done: null });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={state.busy}
        onClick={() => {
          setState({ busy: true, error: null, done: null });
          send(url, body)
            .then(() => {
              setState({ busy: false, error: null, done: "Done" });
              router.refresh();
            })
            .catch((err) => setState({ busy: false, error: err.message, done: null }));
        }}
      >
        {state.busy ? busyLabel ?? "Running…" : label}
      </Button>
      {state.error ? <span className="text-xs text-destructive">{state.error}</span> : null}
    </div>
  );
}

export function TagRun({ tags, counts, current }: { tags: string[]; counts: Record<string, number>; current: string }) {
  const router = useRouter();
  const [tag, setTag] = useState(current);
  const [refresh, setRefresh] = useState(false);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className="h-8 min-w-48 rounded-lg border border-input bg-transparent px-2 text-sm"
        value={tag}
        onChange={(event) => {
          setTag(event.target.value);
          router.push(`/titles?tag=${encodeURIComponent(event.target.value)}`);
        }}
      >
        <option value="">Pick a product tag</option>
        {tags.map((item) => (
          <option key={item} value={item}>{item} ({counts[item] ?? 0})</option>
        ))}
      </select>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        <input type="checkbox" checked={refresh} onChange={(event) => setRefresh(event.target.checked)} /> Re-read competitor pages
      </label>
      <Button
        size="sm"
        disabled={!tag || state.busy}
        onClick={() => {
          setState({ busy: true, error: null });
          send("/api/titles/run", { tag, refreshCompetitors: refresh })
            .then(() => {
              setState({ busy: false, error: null });
              router.refresh();
            })
            .catch((err) => setState({ busy: false, error: err.message }));
        }}
      >
        {state.busy ? "Running rename…" : "Run rename"}
      </Button>
      {state.error ? <span className="text-xs text-destructive">{state.error}</span> : null}
    </div>
  );
}

function decode(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0) return new TextDecoder("utf-16le").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes);
}

export function KeywordUpload() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="file"
        accept=".csv,.tsv,.txt"
        className="text-xs"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          setMsg("Uploading…");
          try {
            const text = decode(await file.arrayBuffer());
            const result = await send("/api/titles/keywords", { text, filename: file.name });
            setMsg(`Loaded ${result.count} keywords.`);
            router.refresh();
          } catch (err) {
            setMsg(err instanceof Error ? err.message : "Upload failed");
          }
        }}
      />
      {msg ? <span className="text-xs text-muted-foreground">{msg}</span> : null}
    </div>
  );
}

export function TitleSettingsForm({ competitors, template, maxWords }: { competitors: string[]; template: string; maxWords: number }) {
  const router = useRouter();
  const [list, setList] = useState(competitors.join("\n"));
  const [tpl, setTpl] = useState(template);
  const [words, setWords] = useState(String(maxWords));
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <label className="block text-xs text-muted-foreground">Competitor stores (one domain per line; their /collections/all?sort_by=best-selling page is read)</label>
      <Textarea rows={6} value={list} onChange={(event) => setList(event.target.value)} />
      <label className="block text-xs text-muted-foreground">Title template ({"{name} {adjective} {keyword} {useCase} {usp}"})</label>
      <Input value={tpl} onChange={(event) => setTpl(event.target.value)} />
      <label className="block text-xs text-muted-foreground">Max words</label>
      <Input className="w-24" value={words} onChange={(event) => setWords(event.target.value)} inputMode="numeric" />
      <Button
        size="sm"
        onClick={() =>
          send("/api/titles/settings", { competitors: list, template: tpl, maxWords: Number(words) })
            .then(() => {
              setMsg("Saved");
              router.refresh();
            })
            .catch((err) => setMsg(err.message))
        }
      >
        Save Title Rename settings
      </Button>
      {msg ? <span className="ml-2 text-xs text-muted-foreground">{msg}</span> : null}
    </div>
  );
}
