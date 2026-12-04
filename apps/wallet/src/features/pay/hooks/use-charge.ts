import type { Address } from "@solana/kit";
import { useClient } from "@solana/react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  type ChargeLoadResult,
  loadCharge,
} from "#/features/pay/utils/load-charge";
import type {
  ChargeLoadFailure,
  ChargeProblem,
  PayableCharge,
  PaymentLink,
} from "#/features/pay/utils/payable-charge";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";

export type ChargeState =
  | { status: "loading" }
  | { status: "failed"; problem: ChargeLoadFailure; retry: () => void }
  | { status: "rejected"; problem: ChargeProblem }
  | { status: "ready"; charge: PayableCharge };

type Result = {
  link: PaymentLink;
  attempt: number;
  result: ChargeLoadResult;
};

/**
 * Loads `link` once, with the payer's session and the wallet's RPC: the
 * charge and its merchant's attestation. It never retries on its own: the
 * failed state carries the `retry` for the screen's button.
 */
export function useCharge(link: PaymentLink, payer: Address): ChargeState {
  const { api } = useConnectedAccount();
  const { rpc } = useClient<SolanaClient>();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Result>();

  useEffect(() => {
    const controller = new AbortController();
    void loadCharge(link, {
      api,
      rpc,
      payer,
      signal: controller.signal,
    }).then((result) => {
      if (!controller.signal.aborted) setLoaded({ link, attempt, result });
    });
    return () => controller.abort();
  }, [api, rpc, payer, link, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  return useMemo<ChargeState>(() => {
    // A result for another link or an earlier attempt is stale.
    if (loaded?.link !== link || loaded.attempt !== attempt) {
      return { status: "loading" };
    }
    const { result } = loaded;
    if (result.ok) return { status: "ready", charge: result.charge };
    return result.retryable
      ? { status: "failed", problem: result.problem, retry }
      : { status: "rejected", problem: result.problem };
  }, [loaded, link, attempt, retry]);
}
