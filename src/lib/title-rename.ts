import { titleIssues } from "@/lib/titles";

export type KeywordRow = { keyword: string; volume: number; competition?: string };

/** Parse a Google Keyword Planner export (UTF-16 tab-separated or UTF-8 CSV, with the two title lines on top). */
export function parseKeywordPlannerExport(text: string): KeywordRow[] {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r/g, "");
  const lines = clean.split("\n").filter((line) => line.trim().length);
  const headerIndex = lines.findIndex((line) => /keyword/i.test(line) && /avg\.?\s*monthly\s*searches/i.test(line));
  if (headerIndex < 0) return [];
  const sep = lines[headerIndex].includes("\t") ? "\t" : ",";
  const split = (line: string): string[] => {
    if (sep === "\t") return line.split("\t").map((cell) => cell.trim().replace(/^"|"$/g, ""));
    const out: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        out.push(cell.trim());
        cell = "";
      } else cell += ch;
    }
    out.push(cell.trim());
    return out;
  };
  const header = split(lines[headerIndex]).map((h) => h.toLowerCase());
  const kIdx = header.findIndex((h) => h === "keyword" || h === "keywords");
  const vIdx = header.findIndex((h) => /avg\.?\s*monthly\s*searches/.test(h));
  const cIdx = header.findIndex((h) => h === "competition");
  if (kIdx < 0 || vIdx < 0) return [];
  const rows = new Map<string, KeywordRow>();
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = split(line);
    const keyword = (cells[kIdx] ?? "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!keyword) continue;
    const volume = parseVolume(cells[vIdx] ?? "");
    if (volume == null) continue;
    const prev = rows.get(keyword);
    if (!prev || prev.volume < volume) rows.set(keyword, { keyword, volume, competition: cIdx >= 0 ? cells[cIdx] : undefined });
  }
  return [...rows.values()].sort((a, b) => b.volume - a.volume);
}

/** "12,100", "1K – 10K" (takes the lower bound), "1.5K". */
export function parseVolume(raw: string): number | null {
  const text = raw.trim().replace(/,/g, "");
  if (!text || text === "--") return null;
  const first = text.split(/[–-]/)[0].trim();
  const m = first.match(/^([\d.]+)\s*([kKmM]?)$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2].toLowerCase() === "k" ? 1000 : m[2].toLowerCase() === "m" ? 1_000_000 : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Ordered product handles from a Shopify /collections/all?sort_by=best-selling page. */
export function handlesFromCollectionHtml(html: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of html.matchAll(/\/products\/([a-z0-9][a-z0-9-]*)/gi)) {
    const handle = m[1].toLowerCase();
    if (seen.has(handle)) continue;
    seen.add(handle);
    out.push(handle);
  }
  return out;
}

export function titleFromHandle(handle: string): string {
  return handle.replace(/-+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const GROUPS: { key: string; detect: RegExp; phrases: string[] }[] = [
  { key: "sconce", detect: /\bsconces?\b|\bwall (light|lamp)s?\b|\bvanity\b/i, phrases: ["sconce", "wall light", "wall lamp", "vanity light", "wall sconce"] },
  { key: "pendant", detect: /\bpendants?\b|\bhanging\b/i, phrases: ["pendant", "hanging light", "pendant light"] },
  { key: "chandelier", detect: /\bchandeliers?\b/i, phrases: ["chandelier"] },
  { key: "ceiling", detect: /\bflush\b|\bceiling\b/i, phrases: ["flush mount", "ceiling light", "semi flush", "ceiling lamp"] },
  { key: "lamp", detect: /\blamps?\b|\bnight light\b|\bcenterpiece\b/i, phrases: ["lamp", "table lamp", "night light", "desk lamp", "floor lamp"] },
];

export function productGroups(text: string) {
  return GROUPS.filter((g) => g.detect.test(text));
}

const ATTRIBUTE_WORDS = new Set([
  "black", "white", "brass", "gold", "nickel", "bronze", "chrome", "silver", "crystal", "marble", "alabaster",
  "rattan", "bamboo", "wood", "wooden", "glass", "linen", "amber", "travertine", "ceramic", "porcelain", "fabric",
  "kitchen", "dining", "bedroom", "bathroom", "hallway", "outdoor", "living", "nursery", "island", "foyer", "entry",
  "modern", "vintage", "farmhouse", "industrial", "boho", "plug", "battery", "led", "usb",
]);

const STOP = new Set(["for", "with", "and", "the", "a", "of", "in", "to", "light", "lights", "lighting", "lamp", "lamps"]);

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** Romas format: {Female Luxury Name} {Adjective} {Product Type} for {use cases} with {USP}. */
export function parseRomasTitle(title: string) {
  const t = title.trim().replace(/\s+/g, " ");
  const [head, afterFor = ""] = t.split(/\s+for\s+/i);
  const [useCase = "", usp = ""] = afterFor.split(/\s+with\s+/i);
  let headPart = head;
  let uspPart = usp;
  if (!afterFor && /\s+with\s+/i.test(head)) {
    const [h, u] = head.split(/\s+with\s+/i);
    headPart = h;
    uspPart = u;
  }
  const headWords = headPart.split(" ");
  return { name: headWords[0] ?? "", descriptor: headWords.slice(1).join(" "), useCase: useCase.trim(), usp: uspPart.trim() };
}

export function titleCase(text: string): string {
  return text
    .split(" ")
    .map((w) => (w.length <= 2 && /^(of|in|to|a)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export type Candidate = { phrase: string; volume: number | null; competitorCount: number; competitorExample?: string };

export type TitleOption = { title: string; keyword: string; volume: number | null; competitorCount: number; reasoning: string };

export function fillTemplate(
  template: string,
  parts: { name: string; keyword: string; useCase: string; usp: string; adjective: string },
  maxWords: number,
): string {
  const keywordWords = new Set(words(parts.keyword));
  // Drop a use case already said by the keyword (e.g. "vanity light" + "for Vanities").
  const useCaseRedundant = parts.useCase && words(parts.useCase).every((w) => keywordWords.has(w) || keywordWords.has(w.replace(/ies$/, "y").replace(/s$/, "")));
  const uspRedundant = parts.usp && words(parts.usp).every((w) => keywordWords.has(w));
  const variants = [
    { useCase: useCaseRedundant ? "" : parts.useCase, usp: uspRedundant ? "" : parts.usp },
    { useCase: useCaseRedundant ? "" : parts.useCase, usp: "" },
    { useCase: "", usp: uspRedundant ? "" : parts.usp },
    { useCase: "", usp: "" },
  ];
  let last = "";
  for (const v of variants) {
    let out = template
      .replace("{name}", parts.name)
      .replace("{adjective}", parts.adjective)
      .replace("{keyword}", titleCase(parts.keyword))
      .replace("{useCase}", v.useCase)
      .replace("{usp}", v.usp);
    if (!v.useCase) out = out.replace(/\s+for\s+(?=with\b|$)/i, " ").replace(/\s+for\s*$/i, "");
    if (!v.usp) out = out.replace(/\s+with\s*$/i, "");
    out = out.replace(/\s+/g, " ").trim();
    last = out;
    if (out.split(" ").length <= maxWords) return out;
  }
  return last;
}

/** Candidate phrases for a product: Keyword Planner volume first, then phrases competitors use in best-seller titles. */
export function candidatePhrases(
  product: { title: string; productType: string; tags: string[] },
  keywords: KeywordRow[],
  competitorTitles: { domain: string; titles: string[] }[],
): Candidate[] {
  const text = `${product.title} ${product.productType}`;
  const groups = productGroups(text);
  const own = new Set(words(`${product.title} ${product.tags.join(" ")} ${product.productType}`));
  const relevant = (phrase: string) => {
    const p = phrase.toLowerCase();
    if (!groups.some((g) => g.phrases.some((gp) => p.includes(gp)))) return false;
    const foreign = words(p).filter((w) => ATTRIBUTE_WORDS.has(w) && !own.has(w) && !own.has(`${w}s`));
    return foreign.length === 0;
  };
  const compCount = (phrase: string) => {
    let count = 0;
    let example: string | undefined;
    for (const store of competitorTitles) {
      const hit = store.titles.find((t) => t.toLowerCase().includes(phrase.toLowerCase()));
      if (hit) {
        count += 1;
        example ??= `${store.domain}: ${hit}`;
      }
    }
    return { count, example };
  };
  const out = new Map<string, Candidate>();
  for (const k of keywords) {
    if (k.keyword.split(" ").length > 4 || !relevant(k.keyword)) continue;
    const c = compCount(k.keyword);
    out.set(k.keyword, { phrase: k.keyword, volume: k.volume, competitorCount: c.count, competitorExample: c.example });
  }
  // Competitor phrases: 2-3 word n-grams ending in a fixture phrase.
  const counts = new Map<string, number>();
  for (const store of competitorTitles) {
    const seen = new Set<string>();
    for (const t of store.titles) {
      const w = words(t);
      for (let n = 2; n <= 3; n += 1) {
        for (let i = 0; i + n <= w.length; i += 1) {
          const gram = w.slice(i, i + n).join(" ");
          if (STOP.has(w[i]) || /^\d/.test(w[i])) continue;
          if (!relevant(gram)) continue;
          if (!groups.some((g) => g.phrases.some((gp) => gram.endsWith(gp)))) continue;
          seen.add(gram);
        }
      }
    }
    for (const g of seen) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  for (const [gram, n] of counts) {
    if (out.has(gram) || n < 2) continue;
    const c = compCount(gram);
    out.set(gram, { phrase: gram, volume: null, competitorCount: n, competitorExample: c.example });
  }
  for (const g of groups) {
    for (const phrase of g.phrases) {
      if (!out.has(phrase) && relevant(phrase) && phrase.includes(" ")) {
        const c = compCount(phrase);
        out.set(phrase, { phrase, volume: null, competitorCount: c.count, competitorExample: c.example });
      }
    }
  }
  return [...out.values()].sort(
    (a, b) => (b.volume ?? -1) - (a.volume ?? -1) || b.competitorCount - a.competitorCount || a.phrase.length - b.phrase.length,
  );
}

export function buildTitleOptions(
  product: { title: string; productType: string; tags: string[] },
  candidates: Candidate[],
  context: { template: string; maxWords: number; storeTitles: string[]; competitorStores: number },
): TitleOption[] {
  const parsed = parseRomasTitle(product.title);
  const others = new Set(context.storeTitles.map((t) => t.toLowerCase()).filter((t) => t !== product.title.toLowerCase()));
  const options: TitleOption[] = [];
  const used = new Set<string>();
  for (const c of candidates) {
    if (options.length >= 3) break;
    const keyword = c.phrase;
    const descriptorWords = parsed.descriptor.split(" ").filter(Boolean);
    const kw = new Set(words(keyword));
    const adjective = descriptorWords.filter((w) => !kw.has(w.toLowerCase()) && !/^(sconce|pendant|lamp|light|chandelier|mount|flush|ceiling)s?$/i.test(w)).slice(0, 2).join(" ");
    const title = fillTemplate(context.template, { name: parsed.name, keyword, useCase: parsed.useCase, usp: parsed.usp, adjective }, context.maxWords);
    const key = title.toLowerCase();
    if (used.has(key) || others.has(key) || key === product.title.toLowerCase()) continue;
    if (titleIssues(title).length) continue;
    used.add(key);
    const why: string[] = [];
    why.push(
      c.volume != null
        ? `“${keyword}” has ${c.volume.toLocaleString("en-US")} average monthly searches, so it goes right after the name.`
        : `“${keyword}” has no Keyword Planner volume yet (upload an export to rank by volume).`,
    );
    why.push(
      c.competitorCount
        ? `${c.competitorCount} of ${context.competitorStores} competitor best-seller pages use it${c.competitorExample ? ` (${c.competitorExample})` : ""}.`
        : `None of the ${context.competitorStores} competitor best-seller pages use it, so it is less crowded.`,
    );
    why.push(`Keeps Romas's format: name first, ${title.split(" ").length} words (max ${context.maxWords}), no other LoominHaus product has this title.`);
    options.push({ title, keyword, volume: c.volume, competitorCount: c.competitorCount, reasoning: why.join(" ") });
  }
  return options;
}
