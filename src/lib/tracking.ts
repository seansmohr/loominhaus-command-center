export type TrackingBucket =
  | "failed_attempt"
  | "exception"
  | "expired"
  | "pickup"
  | "missing_tracking"
  | "stuck";

export type TrackingSettings = {
  stuckDays: number;
  expiredDays: number;
  failedAttempts: number;
};

export function classifyShipment(
  input: {
    shipmentStatus: string | null;
    hasTracking: boolean;
    daysSinceUpdate: number | null;
    deliveryAttempts: number;
    awaitingPickup: boolean;
    fulfilled: boolean;
  },
  settings: TrackingSettings,
): TrackingBucket | null {
  const status = (input.shipmentStatus ?? "").toLowerCase();
  if (
    input.deliveryAttempts >= settings.failedAttempts ||
    status === "attempted_delivery" ||
    status === "failure"
  ) {
    return "failed_attempt";
  }
  if (status === "exception") return "exception";
  if (
    status === "expired" ||
    (input.hasTracking &&
      status !== "delivered" &&
      status !== "ready_for_pickup" &&
      input.daysSinceUpdate != null &&
      input.daysSinceUpdate >= settings.expiredDays)
  ) {
    return "expired";
  }
  if (input.awaitingPickup || status === "ready_for_pickup") return "pickup";
  if (input.fulfilled && !input.hasTracking) return "missing_tracking";
  if (
    input.hasTracking &&
    status !== "delivered" &&
    status !== "" &&
    input.daysSinceUpdate != null &&
    input.daysSinceUpdate >= settings.stuckDays
  ) {
    return "stuck";
  }
  return null;
}
