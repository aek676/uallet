import type { Address, Signature } from "@solana/kit";
import { z } from "zod";

import { createSampleStore } from "@repo/payments/sample-store";
import { addressSchema, signatureSchema } from "@repo/payments/schemas";
import type { TransferRequest } from "@repo/payments/solana-pay";

export interface SentPayment {
  /** The charge's first reference, the one `findEarlierPayment` checks. */
  reference: Address;
  signature: Signature;
  /** `false`: we don't know how it ended, and it may have landed. */
  confirmed: boolean;
  /**
   * For an unconfirmed attempt: a block height, in decimal (JSON has no
   * bigint), the wallet read at `confirmed` after the attempt. Its blockhash
   * can't be newer, so it bounds when the attempt can no longer land
   * (`resolveSentPayment`). Missing until the wallet first checks the
   * attempt again.
   */
  heightBound?: string;
}

const sentPaymentSchema = z.object({
  reference: addressSchema,
  signature: signatureSchema,
  confirmed: z.boolean(),
  heightBound: z
    .string()
    .regex(/^[0-9]{1,20}$/)
    .optional(),
});

/**
 * The last payments sent from this device, so reloading `/pay` still knows
 * the charge was paid, or may have been, without waiting for the RPC.
 */
export const sentPayments = createSampleStore<SentPayment>({
  key: "uallet:wallet:sent-payments:v1",
  limit: 50,
  parse: (value) => sentPaymentSchema.safeParse(value).data ?? null,
});

export function recordSentPayment(
  request: Pick<TransferRequest, "reference">,
  signature: Signature,
  confirmed: boolean,
) {
  const [reference] = request.reference;
  if (reference !== undefined) {
    sentPayments.add({ reference, signature, confirmed });
  }
}

/** Records `heightBound` for `sent`: the latest record for its charge. */
export function recordHeightBound(sent: SentPayment, heightBound: bigint) {
  sentPayments.add({ ...sent, heightBound: heightBound.toString() });
}

export function findSentPayment(
  payments: readonly SentPayment[],
  request: Pick<TransferRequest, "reference">,
): SentPayment | null {
  const [reference] = request.reference;
  return (
    payments.findLast((payment) => payment.reference === reference) ?? null
  );
}
