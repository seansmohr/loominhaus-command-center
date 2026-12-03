function cell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  if (rows.length === 0 && !columns?.length) return "";
  const headers = columns ?? Object.keys(rows[0] ?? {});
  const lines = [headers.map(cell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => cell(row[header])).join(","));
  }
  return lines.join("\n");
}

export function parseCostCsv(text: string): { sku: string; landedCost: number }[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const header = lines[0].toLowerCase();
  const start = header.includes("sku") ? 1 : 0;
  const rows: { sku: string; landedCost: number }[] = [];
  for (const line of lines.slice(start)) {
    const [sku, cost] = line.split(",").map((part) => part.trim().replace(/^"|"$/g, ""));
    const landedCost = Number(cost);
    if (!sku || !Number.isFinite(landedCost)) continue;
    rows.push({ sku, landedCost });
  }
  return rows;
}
