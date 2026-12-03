import { Badge } from "@/components/ui/badge";
import { usd, pct, roasText, roasTone, type RoasTone } from "@/lib/format";

export function DemoBanner({ visibility }: { visibility: string }) {
  if (visibility === "demo") {
    return (
      <div className="mb-4 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-950">
        Demo mode is on. These snapshots are seeded for LoominHaus so the desk is usable. They are not live Shopify or Google Ads numbers.
      </div>
    );
  }
  if (visibility === "blocked") {
    return (
      <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
        Demo snapshots are in the database, and DEMO_MODE is off, so the numbers stay hidden. Turn demo mode on, or clear the snapshots in Admin and connect the live credentials.
      </div>
    );
  }
  return null;
}

export function NotConnected({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card/60 px-4 py-8 text-center">
      <p className="font-medium">{title}</p>
      <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">{detail}</p>
    </div>
  );
}

export function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: RoasTone }) {
  return (
    <div className="rounded-xl bg-card px-4 py-3 ring-1 ring-border">
      <p className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className={`mt-1 inline-block rounded-sm px-1.5 py-0.5 font-mono text-lg leading-none font-medium tabular-nums tracking-tight ${tone ? TONE[tone] : ""}`}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const TONE: Record<RoasTone, string> = {
  bad: "bg-red-100 text-red-800",
  warn: "bg-amber-100 text-amber-900",
  ok: "bg-amber-100 text-amber-900",
  good: "bg-emerald-100 text-emerald-800",
  none: "bg-transparent text-muted-foreground",
};

export { TONE };

export function RoasCell({ value }: { value: number | null }) {
  return (
    <span className={`inline-flex min-w-14 w-full justify-end rounded-sm px-2 py-1 font-mono text-xs tabular-nums ${TONE[roasTone(value)]}`}>
      {roasText(value)}
    </span>
  );
}

export function Direction({ value }: { value: "up" | "down" | "flat" | "unknown" }) {
  const label = value === "up" ? "Up" : value === "down" ? "Down" : value === "flat" ? "Flat" : "—";
  const tone = value === "up" ? "good" : value === "down" ? "bad" : "none";
  return <span className={`rounded px-1.5 py-0.5 text-xs ${TONE[tone]}`}>{label}</span>;
}

export function Money({ value }: { value: number | null | undefined }) {
  return <span className="font-mono tabular-nums">{usd(value)}</span>;
}

export function Percent({ value }: { value: number | null | undefined }) {
  return <span className="font-mono tabular-nums">{pct(value)}</span>;
}

export function PageIntro({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="mb-4">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{lede}</p>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const variant = status === "ACTIVE" || status === "approved" || status === "pending" ? "secondary" : "outline";
  return <Badge variant={variant}>{status}</Badge>;
}
