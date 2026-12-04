"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { archiveConfirmCopy, type ArchivableTag } from "@/lib/archive-copy";

export function ArchiveButton({
  productId,
  title,
  tag,
  reason,
}: {
  productId: string;
  title: string;
  tag: ArchivableTag;
  reason: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const copy = archiveConfirmCopy({ title, tag, reason });

  function open() {
    setMessage(null);
    dialog.current?.showModal();
  }

  function close() {
    if (busy) return;
    dialog.current?.close();
  }

  async function confirm() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/ads/archive", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; title?: string };
      if (!response.ok) throw new Error(data.error || "Archive failed");
      setMessage({ ok: true, text: `${data.title ?? title} is now archived in Shopify.` });
      dialog.current?.close();
      router.refresh();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Archive failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1">
      <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={open} data-testid="archive-button">
        Archive
      </Button>
      {message ? (
        <p className={`mt-1 text-[10px] leading-tight ${message.ok ? "text-emerald-800" : "text-destructive"}`}>{message.text}</p>
      ) : null}
      <dialog
        ref={dialog}
        className="w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-card p-4 text-foreground shadow-lg ring-1 ring-foreground/10 backdrop:bg-black/40"
        onClose={() => undefined}
      >
        <form method="dialog" className="space-y-3" onSubmit={(event) => event.preventDefault()}>
          <h2 className="text-sm font-medium" data-testid="archive-dialog-heading">{copy.heading}</h2>
          <p className="text-sm text-muted-foreground">{copy.body}</p>
          {message && !message.ok ? <p className="text-sm text-destructive">{message.text}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => void confirm()} data-testid="archive-confirm">
              {busy ? "Archiving…" : "Archive"}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
