import { IntegrationError } from "@/lib/errors";

export type AddressInput = {
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  province?: string | null;
  zip?: string | null;
  country?: string | null;
};

export type AddressVerdict = {
  status: "valid" | "suspect" | "invalid";
  message: string;
  source: "google" | "heuristic";
};

export function heuristicAddress(address: AddressInput): AddressVerdict {
  const line = (address.address1 ?? "").trim();
  const zip = (address.zip ?? "").trim();
  const city = (address.city ?? "").trim();
  if (!line || !city) {
    return { status: "invalid", message: "Missing street or city.", source: "heuristic" };
  }
  if (!zip) return { status: "invalid", message: "ZIP code is missing.", source: "heuristic" };
  if (!/^\d{5}(-\d{4})?$/.test(zip)) {
    return { status: "suspect", message: "ZIP code is not a 5-digit US code.", source: "heuristic" };
  }
  if (/po box/i.test(line) && /apt/i.test(address.address2 ?? "")) {
    return {
      status: "suspect",
      message: "PO Box mixed with an apartment line.",
      source: "heuristic",
    };
  }
  return { status: "valid", message: "Heuristic check passed.", source: "heuristic" };
}

export async function validateWithGoogle(
  address: AddressInput,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AddressVerdict> {
  if (!apiKey) {
    throw new IntegrationError("GOOGLE_MAPS_API_KEY is not set", "not_connected");
  }
  const response = await fetchImpl(
    `https://addressvalidation.googleapis.com/v1:validateAddress?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address: {
          regionCode: address.country || "US",
          addressLines: [address.address1, address.address2].filter(Boolean),
          locality: address.city,
          administrativeArea: address.province,
          postalCode: address.zip,
        },
      }),
    },
  );
  const json = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    result?: {
      verdict?: {
        addressComplete?: boolean;
        hasUnconfirmedComponents?: boolean;
        hasReplacedComponents?: boolean;
        possibleNextAction?: string;
      };
    };
  };
  if (!response.ok) {
    throw new IntegrationError(
      json.error?.message || `Address Validation failed (${response.status})`,
      "upstream",
    );
  }
  const verdict = json.result?.verdict;
  if (!verdict?.addressComplete || verdict.possibleNextAction === "FIX") {
    return { status: "invalid", message: "Google marked this address incomplete.", source: "google" };
  }
  if (verdict.hasUnconfirmedComponents || verdict.hasReplacedComponents) {
    return {
      status: "suspect",
      message: "Google confirmed the address with inferred or unconfirmed parts.",
      source: "google",
    };
  }
  return { status: "valid", message: "Google confirmed this address.", source: "google" };
}
