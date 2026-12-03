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

export function DecideButtons({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function go(action: "approve" | "reject") {
    setPending(true);
    setError(null);
    try {
      await send(`/api/proposals/${id}`, { action });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={pending} onClick={() => void go("approve")}>
        Approve
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => void go("reject")}>
        Reject
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </div>
  );
}

export function SimplePost({ url, label, body }: { url: string; label: string; body?: unknown }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          send(url, body)
            .then(() => router.refresh())
            .catch((err) => setError(err.message))
        }
      >
        {label}
      </Button>
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function CostForm({ variantId }: { variantId: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        send("/api/cogs/cost", { variantId, landedCost: Number(value) })
          .then(() => {
            setValue("");
            router.refresh();
          })
          .catch((err) => setError(err.message));
      }}
    >
      <Input className="h-7 w-20" value={value} onChange={(event) => setValue(event.target.value)} placeholder="Cost" inputMode="decimal" />
      <Button size="xs" type="submit">Save</Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </form>
  );
}

export function CsvImport() {
  const router = useRouter();
  const [csv, setCsv] = useState("sku,landed_cost\n");
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        send("/api/cogs/import", { csv })
          .then((data) => {
            setMessage(`Updated ${data.updated} variants.`);
            router.refresh();
          })
          .catch((err) => setMessage(err.message));
      }}
    >
      <Textarea value={csv} onChange={(event) => setCsv(event.target.value)} className="font-mono text-xs" />
      <Button size="sm" type="submit">Import CSV</Button>
      {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
    </form>
  );
}

export function NoteForm({ storeId }: { storeId: string }) {
  const router = useRouter();
  const [competitor, setCompetitor] = useState("");
  const [observation, setObservation] = useState("");
  return (
    <form
      className="grid gap-2 md:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        send("/api/research/notes", { storeId, competitor, observation }).then(() => {
          setCompetitor("");
          setObservation("");
          router.refresh();
        });
      }}
    >
      <Input value={competitor} onChange={(event) => setCompetitor(event.target.value)} placeholder="Competitor" required />
      <Input value={observation} onChange={(event) => setObservation(event.target.value)} placeholder="What they added" required />
      <Button size="sm" type="submit">Add note</Button>
    </form>
  );
}

export function ChangeForm({ storeId }: { storeId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        send("/api/cvr", { storeId, title, description }).then(() => {
          setTitle("");
          setDescription("");
          router.refresh();
        });
      }}
    >
      <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What changed" required />
      <Textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Why it matters" required />
      <Button size="sm" type="submit">Log change</Button>
    </form>
  );
}

export function SettingsForm({ settings }: { settings: unknown }) {
  const router = useRouter();
  const [text, setText] = useState(JSON.stringify(settings, null, 2));
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const value = JSON.parse(text);
          send("/api/settings", value)
            .then(() => {
              setMessage("Saved");
              router.refresh();
            })
            .catch((err) => setMessage(err.message));
        } catch {
          setMessage("That is not valid JSON");
        }
      }}
    >
      <Textarea value={text} onChange={(event) => setText(event.target.value)} className="min-h-48 font-mono text-xs" />
      <Button size="sm" type="submit">Save thresholds</Button>
      {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
    </form>
  );
}
