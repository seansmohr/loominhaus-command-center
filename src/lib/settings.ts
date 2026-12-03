import type { ProductCheckThresholds } from "@/lib/calculations";
import type { TrackingSettings } from "@/lib/tracking";

export type AppSettings = {
  productCheck: ProductCheckThresholds;
  zombie: { minLiveDays: number; maxSpend: number; maxImpressions: number };
  tracking: TrackingSettings;
  cogs: { maxPercent: number };
  fees: { rate: number; fixed: number };
};

export const DEFAULT_SETTINGS: AppSettings = {
  productCheck: {
    minSpendWithoutSales: 40,
    roasDropPercent: 15,
    maxCpc: 1.25,
    minClicks: 20,
    minSpend: 25,
    improveRoasBelow: 2,
  },
  zombie: { minLiveDays: 21, maxSpend: 0, maxImpressions: 0 },
  tracking: { stuckDays: 5, expiredDays: 12, failedAttempts: 1 },
  cogs: { maxPercent: 35 },
  fees: { rate: 0.029, fixed: 0.3 },
};

export function mergeSettings(value: unknown): AppSettings {
  const incoming = (value ?? {}) as Partial<AppSettings>;
  return {
    productCheck: { ...DEFAULT_SETTINGS.productCheck, ...(incoming.productCheck ?? {}) },
    zombie: { ...DEFAULT_SETTINGS.zombie, ...(incoming.zombie ?? {}) },
    tracking: { ...DEFAULT_SETTINGS.tracking, ...(incoming.tracking ?? {}) },
    cogs: { ...DEFAULT_SETTINGS.cogs, ...(incoming.cogs ?? {}) },
    fees: { ...DEFAULT_SETTINGS.fees, ...(incoming.fees ?? {}) },
  };
}
