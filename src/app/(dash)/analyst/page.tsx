import { PageIntro } from "@/components/blocks";

export const dynamic = "force-dynamic";

const PROMPTS = [
  "How is ROAS trending?",
  "Where is profit leaking?",
  "Which products are zombies?",
  "Which titles should change?",
];

export default function AnalystPage() {
  return (
    <div>
      <PageIntro
        title="Analyst"
        lede="Ask in the assistant panel. With no Analyst webhook, the local analyst answers only from snapshots already in Postgres and says so. A configured BOT_ANALYST_WEBHOOK_URL replaces that with your own bot."
      />
      <ul className="space-y-2 text-sm text-muted-foreground">
        {PROMPTS.map((prompt) => (
          <li key={prompt} className="rounded-lg bg-card px-3 py-2 ring-1 ring-foreground/10">
            {prompt}
          </li>
        ))}
      </ul>
    </div>
  );
}
