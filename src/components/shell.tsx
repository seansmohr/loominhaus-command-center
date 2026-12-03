"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, PanelRight, RefreshCw } from "lucide-react";
import { TAB_GROUPS, tabByHref } from "@/lib/tabs";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BotPanel } from "@/components/bot-panel";
import { cn } from "cn";

export function AppShell({
  shell,
  children,
}: {
  shell: {
    visibility: string;
    demo: boolean;
    lastSync: { at: string; status: string; message: string | null } | null;
  };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navOpen, setNavOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [assistantsOpen, setAssistantsOpen] = useState(pathname !== "/ads");
  const previousPath = useRef(pathname);
  const current = tabByHref(pathname);

  useEffect(() => {
    if (pathname === "/ads" && previousPath.current !== "/ads") {
      setAssistantsOpen(false);
    }
    previousPath.current = pathname;
  }, [pathname]);

  async function syncNow() {
    setSyncing(true);
    setSyncNote(null);
    try {
      const response = await fetch("/api/sync", { method: "POST" });
      const body = await response.json();
      setSyncNote(body.notes?.[0] ?? body.error ?? "Sync finished");
      router.refresh();
    } catch {
      setSyncNote("Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  const nav = (
    <nav className="flex flex-col gap-4 px-3 py-4">
      {TAB_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="px-2 pb-1 text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
            {group.label}
          </p>
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  onClick={() => setNavOpen(false)}
                  className={cn(
                    "rounded-lg px-2 py-1.5 text-sm",
                    active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="flex items-center gap-2 border-b border-sidebar-border px-4 py-4">
          <LampMark />
          <div>
            <p className="text-sm font-semibold">LoominHaus</p>
            <p className="text-[11px] text-muted-foreground">Command Center</p>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{nav}</div>
      </aside>
      <div className={cn("lg:pl-60", assistantsOpen && "xl:pr-[22rem]")}>
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-background/90 px-4 py-3 backdrop-blur">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{current?.label ?? "Command Center"}</p>
            <p className="truncate text-xs text-muted-foreground">
              {shell.lastSync
                ? `Last sync ${new Date(shell.lastSync.at).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} PT · ${shell.lastSync.status}`
                : "No sync yet"}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={syncNow} disabled={syncing}>
            <RefreshCw className={syncing ? "animate-spin" : ""} />
            Sync
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="hidden xl:inline-flex"
            onClick={() => setAssistantsOpen((open) => !open)}
            aria-pressed={assistantsOpen}
            aria-label={assistantsOpen ? "Hide assistants" : "Show assistants"}
          >
            <PanelRight />
            {assistantsOpen ? "Hide assistants" : "Assistants"}
          </Button>
          <form action="/api/auth/logout" method="post">
            <Button variant="ghost" size="sm" type="submit">
              Sign out
            </Button>
          </form>
        </header>
        {syncNote ? <p className="px-4 pt-3 text-xs text-muted-foreground">{syncNote}</p> : null}
        <main className="px-4 py-5 lg:px-6">{children}</main>
      </div>
      <aside className={cn("fixed inset-y-0 right-0 z-20 hidden w-[22rem] border-l border-border bg-card", assistantsOpen && "xl:flex")}>
        <BotPanel />
      </aside>
      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent side="left" className="bg-sidebar p-0">
          <SheetHeader className="border-b border-sidebar-border">
            <SheetTitle>LoominHaus</SheetTitle>
          </SheetHeader>
          {nav}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function LampMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#3b82f6" />
      <path d="M8 18h12l-2-7H10l-2 7z" fill="#07111f" />
      <path d="M14 6v5M11 21h6" stroke="#07111f" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
