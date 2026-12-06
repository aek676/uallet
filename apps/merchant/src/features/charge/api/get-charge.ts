import type { Address } from "@solana/kit";
import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "@repo/api-client/client";

import {
  chargeRecordSchema,
  type StoredCharge,
} from "#/features/charge/api/charge-schemas";

export type ReadStoredChargeResult =
  | { ok: true; record: StoredCharge }
  | { ok: false; error: "not-found" | "unavailable" };

/**
 * `GET /charges/:reference` with the merchant's session. A charge that isn't
 * this merchant's is a 404, like an unknown one. Never rejects.
 */
export async function getStoredCharge(
  api: ApiClient,
  reference: Address,
  signal?: AbortSignal,
): Promise<ReadStoredChargeResult> {
  try {
    const { data, error, response } = await api
      .charges({ reference })
      .get({ fetch: { signal } });
    if (error) {
      return response?.status === 404
        ? { ok: false, error: "not-found" }
        : { ok: false, error: "unavailable" };
    }

    const parsed = chargeRecordSchema.safeParse(data);
    return parsed.success
      ? { ok: true, record: parsed.data }
      : { ok: false, error: "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

/**
 * The charge as a query: the record, or `null` when the API has no such charge
 * for this merchant. Anything else (API, session or network) is an error, and
 * `refetch` tries again. It isn't kept once nobody watches it (`gcTime: 0`):
 * opening a charge again always reads its current state.
 */
export function getStoredChargeQueryOptions(
  api: ApiClient,
  merchant: Address,
  reference: Address,
) {
  return queryOptions({
    queryKey: ["merchant", merchant, "charges", reference],
    queryFn: async ({ signal }) => {
      const result = await getStoredCharge(api, reference, signal);
      if (result.ok) return result.record;
      if (result.error === "not-found") return null;
      throw new Error("The API couldn't answer for the charge");
    },
    gcTime: 0,
  });
}
