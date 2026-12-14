import { sendAndConfirmTransactionFactory } from "@solana/kit";
import { useAction, useClient } from "@solana/react";

import { reportPaidCharge } from "#/features/pay/api/report-paid-charge";
import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import { classifyPaymentFailure } from "#/features/pay/utils/payment-failure";
import {
  type PaymentMarks,
  toPaymentTiming,
} from "#/features/pay/utils/payment-timing";
import {
  requestPaymentTransaction,
  sendPayment,
} from "#/features/pay/utils/send-payment";
import { withSignTiming } from "#/features/pay/utils/timed-signer";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";
import { paymentTimings } from "#/stores/payment-timings";
import {
  recordSentPayment,
  type SentPaymentDetails,
} from "#/stores/sent-payments";

/**
 * Pays a charge (`sendPayment`) and waits for `confirmed`. Never retries on
 * its own: only the student can decide to try again, after seeing what
 * happened.
 */
export function usePayment() {
  const { signer, api } = useConnectedAccount();
  const { rpc, rpcSubscriptions } = useClient<SolanaClient>();

  // `useAction`'s abort signal isn't forwarded on purpose: once a payment is
  // on its way it can't be cancelled, and we always want to know how it ended.
  const { dispatch, data, error, isRunning } = useAction(
    async (_signal: AbortSignal, charge: PayableCharge) => {
      const marks: PaymentMarks = { startedAt: Date.now() };
      // What the confirmation screen showed: the history has nothing else.
      const details: SentPaymentDetails = {
        payer: signer.address,
        sentAt: marks.startedAt,
        amount: charge.request.amount.toString(),
        merchantName: charge.merchant.name,
        ...(charge.request.message !== undefined && {
          message: charge.request.message,
        }),
      };
      const timedSigner = withSignTiming(signer, {
        onStart: () => {
          marks.signStartedAt ??= Date.now();
        },
        onEnd: () => {
          marks.signedAt = Date.now();
        },
      });

      try {
        const sendAndConfirmTransaction = sendAndConfirmTransactionFactory({
          rpc,
          rpcSubscriptions,
        });

        const signature = await sendPayment({
          request: charge.request,
          signer: timedSigner,
          requestTransaction: () =>
            requestPaymentTransaction(api, charge.link, signer.address),
          sendAndConfirm: (transaction, abortSignal) =>
            sendAndConfirmTransaction(transaction, {
              commitment: "confirmed",
              abortSignal,
            }),
        });
        const confirmedAt = Date.now();

        recordSentPayment(charge.request, signature, true, details);
        const timing = toPaymentTiming(signature, marks, confirmedAt);
        if (timing) paymentTimings.add(timing);
        void reportPaidCharge({
          api,
          reference: charge.link.reference,
          signature,
        });
        return { signature, timing };
      } catch (sendError) {
        const failure = classifyPaymentFailure(sendError);
        if (failure.kind === "unknown") {
          recordSentPayment(charge.request, failure.signature, false, details);
          void reportPaidCharge({
            api,
            reference: charge.link.reference,
            signature: failure.signature,
          });
        }
        throw sendError;
      }
    },
  );

  return {
    pay: dispatch,
    paying: isRunning,
    signature: data?.signature,
    timing: data?.timing ?? null,
    failure: error === undefined ? null : classifyPaymentFailure(error),
  };
}
