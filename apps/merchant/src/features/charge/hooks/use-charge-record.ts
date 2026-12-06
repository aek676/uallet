import type { Address } from "@solana/kit";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ApiClient } from "@repo/api-client/client";

import { type StoredCharge } from "#/features/charge/api/charge-schemas";
import {
  readStoredCharge,
  type ReadStoredChargeResult,
} from "#/features/charge/api/get-charge";

export type ChargeRecordState =
  | { status: "loading" }
  /** The API has no such charge for this merchant. */
  | { status: "not-found" }
  /** The API, the session or the network didn't answer: `retry` tries again. */
  | { status: "failed"; retry: () => void }
  | { status: "ready"; record: StoredCharge };

type Result = {
  reference: Address;
  attempt: number;
  result: ReadStoredChargeResult;
};

/**
 * Loads `reference` once, with the merchant's session. It never retries on
 * its own: the failed state carries the `retry` for the screen's button. The
 * charge isn't polled: the screen computes its expiry from `expiresAt`.
 */
export function useChargeRecord(
  api: ApiClient,
  reference: Address,
): ChargeRecordState {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Result>();

  useEffect(() => {
    const controller = new AbortController();
    void readStoredCharge(api, reference, controller.signal).then((result) => {
      if (!controller.signal.aborted) setLoaded({ reference, attempt, result });
    });
    return () => controller.abort();
  }, [api, reference, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  return useMemo<ChargeRecordState>(() => {
    // A result for another reference or an earlier attempt is stale.
    if (loaded?.reference !== reference || loaded.attempt !== attempt) {
      return { status: "loading" };
    }
    const { result } = loaded;
    if (result.ok) return { status: "ready", record: result.record };
    return result.error === "not-found"
      ? { status: "not-found" }
      : { status: "failed", retry };
  }, [loaded, reference, attempt, retry]);
}
