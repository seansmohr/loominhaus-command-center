const STOP = new Set([
  "for",
  "with",
  "the",
  "and",
  "from",
  "into",
  "onto",
  "over",
  "under",
  "that",
  "this",
  "your",
  "light",
  "lights",
  "lighting",
]);

const PROMO = [
  /free shipping/i,
  /\bbest price\b/i,
  /\bdiscount\b/i,
  /%\s*off/i,
  /\bbuy now\b/i,
  /\bsale\b/i,
  /\bbest\b/i,
];

export function significantWords(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g)?.filter((word) => word.length > 3 && !STOP.has(word)) ?? [];
}

export function titleIssues(title: string): string[] {
  const issues: string[] = [];
  const trimmed = title.trim();
  if (trimmed.length > 150) issues.push("Longer than 150 characters");
  if (trimmed.length > 0 && trimmed.length < 20) issues.push("Too short to describe the product");
  if (PROMO.some((pattern) => pattern.test(trimmed))) issues.push("Contains promotional text");
  const shouted = trimmed
    .split(/\s+/)
    .filter((word) => word.length > 3 && word === word.toUpperCase() && /[A-Z]/.test(word));
  if (shouted.length) issues.push("Uses excessive capitalization");
  const counts = new Map<string, number>();
  for (const word of significantWords(trimmed)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const stuffed = [...counts.entries()].filter(([, count]) => count >= 3).map(([word]) => word);
  if (stuffed.length) issues.push(`Repeats ${stuffed.join(", ")}`);
  return issues;
}

function cleanup(title: string): string {
  const stripped = title
    .replace(/free shipping|best price|buy now|%\s*off/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped
    .split(" ")
    .map((word) =>
      word.length > 3 && word === word.toUpperCase() && /[A-Z]/.test(word)
        ? word[0] + word.slice(1).toLowerCase()
        : word,
    )
    .join(" ");
}

const ATTRIBUTES = new Set([
  "black",
  "white",
  "brass",
  "gold",
  "nickel",
  "bronze",
  "gilded",
  "chrome",
  "silver",
  "crystal",
  "marble",
  "alabaster",
  "rattan",
  "linen",
  "amber",
  "smoke",
  "travertine",
  "cream",
  "kitchen",
  "dining",
  "bedside",
  "hallway",
  "foyer",
  "outdoor",
  "living",
  "island",
  "bedroom",
  "entry",
]);

const FIXTURES = new Set(["pendant", "sconce", "chandelier", "lantern", "flush", "lamp"]);

export function suggestTitle(input: {
  currentTitle: string;
  productType: string;
  tags?: string[];
  keywords: { keyword: string; avgMonthlySearches: number }[];
}): { title: string; reasoning: string[]; changed: boolean } {
  const reasoning: string[] = [];
  const cleaned = cleanup(input.currentTitle);
  const claimed = new Set(significantWords(`${cleaned} ${(input.tags ?? []).join(" ")}`));
  const titleWords = claimed;
  const typeWords = new Set(significantWords(input.productType));
  const ranked = [...input.keywords].sort((a, b) => b.avgMonthlySearches - a.avgMonthlySearches);
  const skipped: string[] = [];
  let chosen: { keyword: string; avgMonthlySearches: number } | null = null;

  for (const keyword of ranked) {
    const words = significantWords(keyword.keyword);
    const relevant = words.some((word) => titleWords.has(word) || typeWords.has(word));
    if (!relevant) {
      skipped.push(`${keyword.keyword} (not relevant)`);
      continue;
    }
    const blob = `${cleaned} ${(input.tags ?? []).join(" ")}`.toLowerCase();
    const unclaimed = words.filter((word) => ATTRIBUTES.has(word) && !blob.includes(word));
    if (unclaimed.length) {
      skipped.push(`${keyword.keyword} (would claim ${unclaimed.join(", ")}, which this product does not use)`);
      continue;
    }
    const foreignFixture = words.filter(
      (word) => FIXTURES.has(word) && !input.productType.toLowerCase().includes(word),
    );
    if (foreignFixture.length) {
      skipped.push(`${keyword.keyword} (names a ${foreignFixture.join(", ")}, not this ${input.productType.toLowerCase()})`);
      continue;
    }
    const repeats = words.filter(
      (word) => cleaned.toLowerCase().split(/[^a-z0-9]+/).filter((part) => part === word).length >= 2,
    );
    if (repeats.length) {
      skipped.push(`${keyword.keyword} (would repeat ${repeats.join(", ")})`);
      continue;
    }
    chosen = keyword;
    break;
  }

  if (!chosen) {
    reasoning.push("No keyword shares a meaningful word with this product, so the title stays as it is.");
    if (skipped.length) reasoning.push(`Skipped: ${skipped.slice(0, 3).join("; ")}.`);
    return { title: cleaned, reasoning, changed: cleaned !== input.currentTitle.trim() };
  }

  reasoning.push(
    `Chose “${chosen.keyword}” (${chosen.avgMonthlySearches.toLocaleString("en-US")} average monthly searches) because it matches this ${input.productType.toLowerCase()} without repeating words already used twice.`,
  );
  const missing = significantWords(chosen.keyword).filter((word) => !cleaned.toLowerCase().includes(word));
  let title = cleaned;
  if (missing.length === 0) {
    reasoning.push(
      "Those words are already in the title. Adding them again would stuff the title and tends to push CPC up.",
    );
  } else {
    title = `${cleaned} ${missing.join(" ")}`.replace(/\s+/g, " ").trim();
    reasoning.push(
      missing.length === 1
        ? `Added “${missing[0]}” once. It is in the chosen keyword and missing from the current title.`
        : `Added ${missing.map((word) => `“${word}”`).join(", ")} once each. They are in the chosen keyword and missing from the current title.`,
    );
  }
  if (skipped.length) reasoning.push(`Skipped: ${skipped.slice(0, 4).join("; ")}.`);
  if (title.length > 150) {
    title = title.slice(0, 150).trim();
    reasoning.push("Trimmed to 150 characters, the Merchant Center title limit.");
  }
  const issues = titleIssues(title);
  if (issues.length) {
    reasoning.push(`The draft still breaks a rule (${issues.join("; ")}), so the cleaned current title is kept.`);
    title = cleaned.length > 150 ? cleaned.slice(0, 150).trim() : cleaned;
  }
  return { title, reasoning, changed: title !== input.currentTitle.trim() };
}
