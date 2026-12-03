import { storeToday, windowStart } from "@/lib/google-ads-core";

export const DATE_RANGE_PRESETS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "Last 7 days" },
  { id: "14d", label: "Last 14 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "month", label: "This month" },
  { id: "custom", label: "Custom" },
] as const;

export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number]["id"];

export type ResolvedDateRange = {
  preset: DateRangePreset;
  start: string;
  end: string;
  label: string;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function shiftIsoDate(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthStart(iso: string): string {
  return `${iso.slice(0, 8)}01`;
}

export function parseDateRangeParams(input: {
  range?: string | string[] | null;
  from?: string | string[] | null;
  to?: string | string[] | null;
}): { range?: string | null; from?: string | null; to?: string | null } {
  const first = (value?: string | string[] | null) => (Array.isArray(value) ? value[0] : value) ?? null;
  return { range: first(input.range), from: first(input.from), to: first(input.to) };
}

export function dateRangeHref(preset: DateRangePreset, start?: string, end?: string): string {
  if (preset === "custom" && start && end) {
    return `/overview?range=custom&from=${start}&to=${end}`;
  }
  return `/overview?range=${preset}`;
}

function presetLabel(preset: Exclude<DateRangePreset, "custom">): string {
  return DATE_RANGE_PRESETS.find((item) => item.id === preset)?.label ?? "Last 7 days";
}

function customLabel(start: string, end: string): string {
  return start === end ? start : `${start} – ${end}`;
}

/** Resolve a URL query to an inclusive start/end date. Missing or invalid values default to last 7 days. */
export function resolveDateRange(
  input: { range?: string | null; from?: string | null; to?: string | null },
  today: string,
): ResolvedDateRange {
  const range = input.range?.trim() || "7d";
  if (range === "today") {
    return { preset: "today", start: today, end: today, label: presetLabel("today") };
  }
  if (range === "yesterday") {
    const start = shiftIsoDate(today, -1);
    return { preset: "yesterday", start, end: start, label: presetLabel("yesterday") };
  }
  if (range === "14d") {
    return { preset: "14d", start: windowStart(today, 14), end: today, label: presetLabel("14d") };
  }
  if (range === "30d") {
    return { preset: "30d", start: windowStart(today, 30), end: today, label: presetLabel("30d") };
  }
  if (range === "month") {
    return { preset: "month", start: monthStart(today), end: today, label: presetLabel("month") };
  }
  if (range === "custom") {
    let start = isIsoDate(input.from) ? input.from : "";
    let end = isIsoDate(input.to) ? input.to : "";
    if (start && end) {
      if (start > end) [start, end] = [end, start];
      if (end > today) end = today;
      return { preset: "custom", start, end, label: customLabel(start, end) };
    }
  }
  return { preset: "7d", start: windowStart(today, 7), end: today, label: presetLabel("7d") };
}

export function resolveDateRangeForZone(
  input: { range?: string | null; from?: string | null; to?: string | null },
  timeZone = "America/Los_Angeles",
  now = new Date(),
): ResolvedDateRange {
  return resolveDateRange(input, storeToday(timeZone, now));
}

export function daysInRange<T extends { date: string }>(days: T[], start: string, end: string): T[] {
  return days.filter((day) => day.date >= start && day.date <= end);
}
