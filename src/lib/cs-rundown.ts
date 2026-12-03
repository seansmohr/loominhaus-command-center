export const CS_ITEM_TYPES = ["ticket", "refund_request", "delay", "return", "other"] as const;
export type CsItemType = (typeof CS_ITEM_TYPES)[number];

const CLOSED = /^(resolved|closed|done|complete|completed|cancelled|canceled)$/i;

export function normalizeCsItemType(value: string | null | undefined): CsItemType | null {
  const key = (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (CS_ITEM_TYPES as readonly string[]).includes(key) ? (key as CsItemType) : null;
}

export function isOpenCsStatus(status: string | null | undefined): boolean {
  const value = (status ?? "").trim();
  if (!value) return true;
  return !CLOSED.test(value);
}

export function parseRundownDate(value: string | null | undefined): Date | null {
  const match = (value ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}
