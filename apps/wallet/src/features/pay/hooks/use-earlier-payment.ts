import type { Signature } from "@solana/kit";
import { useClient } from "@solana/react";
import { useEffect, useState } from "react";

import type { TransferRequest } from "@repo/payments/solana-pay";

import { reportPaidCharge } from "#/features/pay/api/report-paid-charge";
import { findEarlierPayment } from "#/features/pay/utils/earlier-payment";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";

/** Charges have one payment: a handful is plenty. */
const LIMIT = 5;

/**
 * Whether `request` already looks paid, checked once while the student reads
 * the confirmation. A transaction the API refuses (it paid another charge) is
 * not a payment of this one, so it doesn't count. It never delays paying: until it answers, and if it
 * fails, it's `null`.
 */
export function useEarlierPayment(
  request: Pick<TransferRequest, "reference">,
): Signature | null {
  const { rpc } = useClient<SolanaClient>();
  const { api } = useConnectedAccount();
  const [found, setFound] = useState<{
    request: Pick<TransferRequest, "reference">;
    signature: Signature;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    findEarlierPayment(
      request,
      (reference, abortSignal) =>
        rpc
          // `confirmed`: as soon as the wallet itself calls a payment done.
          .getSignaturesForAddress(reference, {
            commitment: "confirmed",
            limit: LIMIT,
          })
          .send({ abortSignal }),
      controller.signal,
      async (signature) => {
        const [charge] = request.reference;
        return (
          charge !== undefined &&
          (await reportPaidCharge(api, charge, signature)) === "refused"
        );
      },
    ).then(
      (signature) => {
        if (signature) setFound({ request, signature });
      },
      // Best effort: a failed check must not stop a payment.
      () => {},
    );
    return () => controller.abort();
  }, [request, rpc, api]);

  // Never report another charge's payment while checking this one.
  return found?.request === request ? found.signature : null;
}
