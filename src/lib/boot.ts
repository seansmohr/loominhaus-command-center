import { clampSyncMinutes } from "@/lib/google-ads-core";
import { isDemoMode } from "@/lib/env";
import { seedDemo } from "@/lib/seed";
import { runSync } from "@/lib/sync";
import { maybeRunDailySnapshot } from "@/lib/product-snapshot";
import { maybeRunCollectionSort } from "@/lib/collection-sort";

const globalForBoot = globalThis as unknown as { loominBooted?: boolean; loominTimer?: NodeJS.Timeout; loominSnapshotTimer?: NodeJS.Timeout; loominSnapshotBusy?: boolean };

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
  // Daily Products snapshot at 7 AM PT. Checked every 5 minutes so a restart after 7 AM still catches up.
  const tickSnapshot = () => {
    if (globalForBoot.loominSnapshotBusy) return;
    globalForBoot.loominSnapshotBusy = true;
    maybeRunDailySnapshot()
      .catch((error) => console.error("Daily products snapshot failed", error))
      .finally(() => {
        globalForBoot.loominSnapshotBusy = false;
      });
  };
  globalForBoot.loominSnapshotTimer = setInterval(tickSnapshot, 5 * 60 * 1000);
  globalForBoot.loominSnapshotTimer.unref?.();
  maybeRunCollectionSort().catch((error) => console.error("Startup collection sort failed", error));
}
