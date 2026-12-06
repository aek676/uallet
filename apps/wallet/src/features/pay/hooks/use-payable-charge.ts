import { useCharge } from "#/features/pay/api/get-charge";
import type {
  ChargeLoadFailure,
  ChargeProblem,
  PayableCharge,
  PaymentLink,
} from "#/features/pay/utils/payable-charge";

export type ChargeState =
  | { status: "loading" }
  | { status: "failed"; problem: ChargeLoadFailure; retry: () => void }
  | { status: "rejected"; problem: ChargeProblem }
  | { status: "ready"; charge: PayableCharge };

/**
 * Loads `link` once, with the payer's session and the wallet's RPC: the
 * charge and its merchant's attestation. It never retries on its own: the
 * failed state carries the `retry` for the screen's button.
 */
export function usePayableCharge(link: PaymentLink): ChargeState {
  const { data, isFetching, refetch } = useCharge(link);

  if (data === undefined || isFetching) return { status: "loading" };
  if (data.ok) return { status: "ready", charge: data.charge };
  return data.retryable
    ? { status: "failed", problem: data.problem, retry: () => void refetch() }
    : { status: "rejected", problem: data.problem };
}
