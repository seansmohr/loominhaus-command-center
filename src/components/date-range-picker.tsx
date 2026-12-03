"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DATE_RANGE_PRESETS,
  dateRangeHref,
  type DateRangePreset,
} from "@/lib/date-range";

function parseLocalDate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function DateRangePicker({
  preset,
  start,
  end,
  today,
  minDate,
}: {
  preset: DateRangePreset;
  start: string;
  end: string;
  today: string;
  minDate: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const selected = useMemo<DateRange>(
    () => ({ from: parseLocalDate(start), to: parseLocalDate(end) }),
    [start, end],
  );

  function go(next: DateRangePreset, from = start, to = end) {
    router.push(dateRangeHref(next, from, to));
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {DATE_RANGE_PRESETS.filter((item) => item.id !== "custom").map((item) => (
        <Button
          key={item.id}
          type="button"
          size="sm"
          variant={preset === item.id ? "default" : "outline"}
          onClick={() => go(item.id)}
        >
          {item.label}
        </Button>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button size="sm" variant={preset === "custom" ? "default" : "outline"} />
          }
        >
          {preset === "custom" ? `${start} – ${end}` : "Custom"}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2">
          <Calendar
            mode="range"
            numberOfMonths={2}
            selected={selected}
            defaultMonth={parseLocalDate(end)}
            disabled={{ before: parseLocalDate(minDate), after: parseLocalDate(today) }}
            onSelect={(range) => {
              if (!range?.from) return;
              if (!range.to) {
                return;
              }
              const from = toIso(range.from);
              const to = toIso(range.to);
              setOpen(false);
              go("custom", from, to);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
