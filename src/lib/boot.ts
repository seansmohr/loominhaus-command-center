import { clampSyncMinutes } from "@/lib/google-ads-core";
import { isDemoMode } from "@/lib/env";
import { seedDemo } from "@/lib/seed";
import { runSync } from "@/lib/sync";

const globalForBoot = globalThis as unknown as { loominBooted?: boolean; loominTimer?: NodeJS.Timeout };

export async function boot() {
  if (globalForBoot.loominBooted) return;
  globalForBoot.loominBooted = true;
  if (isDemoMode()) {
    await seedDemo().catch((error) => {
      console.error("Demo seed failed", error);
    });
  }
  const minutes = clampSyncMinutes(Number(process.env.SYNC_INTERVAL_MINUTES));
  globalForBoot.loominTimer = setInterval(() => {
    runSync("cron").catch((error) => console.error("Scheduled sync failed", error));
  }, minutes * 60 * 1000);
  globalForBoot.loominTimer.unref?.();
}
