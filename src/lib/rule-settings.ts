export type RuleSettings = {
  compareAt30Sales: number;
  compareAt30Clicks: number;
  compareAt50Sales: number;
  improveSpendPct: number;
  removeSpendPct: number;
  archiveRoasBelow: number;
  capMinPct: number;
  capMaxPct: number;
  zombieDays: number;
  zombieMaxSpend: number;
};

/** Jarne's Dec 3, 2026 daily rules. REMOVE is 35% of selling price, as on the board (Sean confirmed). */
export const DEFAULT_RULES: RuleSettings = {
  compareAt30Sales: 1,
  compareAt30Clicks: 8,
  compareAt50Sales: 5,
  improveSpendPct: 25,
  removeSpendPct: 35,
  archiveRoasBelow: 2,
  capMinPct: 30,
  capMaxPct: 40,
  zombieDays: 60,
  zombieMaxSpend: 10,
};

export type TitleSettings = {
  competitors: string[];
  template: string;
  maxWords: number;
};

/** Romas title format: {Female Luxury Name} {Adjective} {Product Type} for {use cases} with {USP}, max 8 words. */
export const DEFAULT_TITLE_SETTINGS: TitleSettings = {
  competitors: [
    "vakkerlight.com",
    "dazuma.us",
    "docos.us",
    "radilum.com",
    "lightfixturesusa.com",
    "lucialiving.com",
  ],
  template: "{name} {adjective} {keyword} for {useCase} with {usp}",
  maxWords: 8,
};

export function mergeRules(value: unknown): RuleSettings {
  const incoming = (value ?? {}) as Partial<RuleSettings>;
  const out = { ...DEFAULT_RULES };
  for (const key of Object.keys(DEFAULT_RULES) as (keyof RuleSettings)[]) {
    const n = Number(incoming[key]);
    if (incoming[key] != null && Number.isFinite(n)) out[key] = n;
  }
  return out;
}

export function mergeTitleSettings(value: unknown): TitleSettings {
  const incoming = (value ?? {}) as Partial<TitleSettings>;
  const competitors = Array.isArray(incoming.competitors)
    ? incoming.competitors.map((item) => normalizeDomain(String(item))).filter(Boolean)
    : DEFAULT_TITLE_SETTINGS.competitors;
  const maxWords = Number(incoming.maxWords);
  return {
    competitors,
    template: typeof incoming.template === "string" && incoming.template.includes("{name}") ? incoming.template : DEFAULT_TITLE_SETTINGS.template,
    maxWords: Number.isFinite(maxWords) && maxWords >= 4 ? Math.round(maxWords) : DEFAULT_TITLE_SETTINGS.maxWords,
  };
}

export function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}
