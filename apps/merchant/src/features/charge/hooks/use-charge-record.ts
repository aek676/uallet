import type { Address } from "@solana/kit";

import { isApiError } from "@repo/api-client/errors";

import type { StoredCharge } from "#/features/charge/api/charge-schemas";
import { useCharge } from "#/features/charge/api/get-charge";

export type ChargeRecordState =
  | { status: "loading" }
  /** The API has no such charge for this merchant. */
  | { status: "not-found" }
  /** The API, the session or the network didn't answer: `retry` tries again. */
  | { status: "failed"; retry: () => void }
  | { status: "ready"; record: StoredCharge };

/**
 * Loads `reference` once, with the merchant's session. It never retries on
 * its own: the failed state carries the `retry` for the screen's button. The
 * charge isn't polled: the screen computes its expiry from `expiresAt`.
 */
export function useChargeRecord(reference: Address): ChargeRecordState {
  const query = useCharge(reference);

  if (query.isFetching && query.data === undefined) {
    return { status: "loading" };
  }
  if (query.isError) {
    return isApiError(query.error) && query.error.status === 404
      ? { status: "not-found" }
      : { status: "failed", retry: () => void query.refetch() };
  }
  if (query.data === undefined) return { status: "loading" };
  return { status: "ready", record: query.data };
}
