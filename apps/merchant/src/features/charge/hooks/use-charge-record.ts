import type { Address } from "@solana/kit";

import { isApiError } from "@repo/api-client/errors";

import type { StoredCharge } from "#/features/charge/api/charge-schemas";
import { useCharge } from "#/features/charge/api/get-charge";

export type ChargeRecordState =
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "failed"; retry: () => void }
  | { status: "ready"; record: StoredCharge };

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
