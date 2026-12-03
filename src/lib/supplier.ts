import { IntegrationError } from "@/lib/errors";
import { env } from "@/lib/env";

export type LandedCostRow = { sku: string; landedCost: number; currency?: string };

export interface SupplierAdapter {
  id: string;
  label: string;
  configured(): boolean;
  fetchLandedCosts(): Promise<LandedCostRow[]>;
}

function parseFulfilzBody(payload: unknown): LandedCostRow[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { products?: unknown[] }).products)
      ? (payload as { products: unknown[] }).products
      : [];
  const rows: LandedCostRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as { sku?: string; landed_cost?: number; landedCost?: number; currency?: string };
    const landedCost = Number(record.landedCost ?? record.landed_cost);
    if (!record.sku || !Number.isFinite(landedCost)) continue;
    rows.push({ sku: record.sku, landedCost, currency: record.currency });
  }
  return rows;
}

export class FulfilzAdapter implements SupplierAdapter {
  id = "fulfilz";
  label = "Fulfilz";

  configured() {
    return Boolean(env("FULFILZ_API_BASE_URL") && env("FULFILZ_API_KEY"));
  }

  async fetchLandedCosts(): Promise<LandedCostRow[]> {
    const base = env("FULFILZ_API_BASE_URL");
    const key = env("FULFILZ_API_KEY");
    if (!base || !key) {
      throw new IntegrationError(
        "Fulfilz is not connected. Set FULFILZ_API_BASE_URL and FULFILZ_API_KEY, or import a CSV.",
        "not_connected",
      );
    }
    const url = `${base.replace(/\/$/, "")}/v1/landed-costs`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new IntegrationError(`Fulfilz request failed (${response.status})`, "upstream");
    }
    return parseFulfilzBody(payload);
  }
}

export function getSupplier(): SupplierAdapter {
  return new FulfilzAdapter();
}
