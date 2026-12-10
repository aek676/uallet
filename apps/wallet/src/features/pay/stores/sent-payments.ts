import {
  type Address,
  type Blockhash,
  isBlockhash,
  type Signature,
} from "@solana/kit";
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
   * The blockhash the transaction was signed with: once it expires, a
   * transaction that hasn't landed never will. Missing in records from
   * before it was kept.
   */
  blockhash?: Blockhash;
}

const sentPaymentSchema = z.object({
  reference: addressSchema,
  signature: signatureSchema,
  confirmed: z.boolean(),
  blockhash: z
    .custom<Blockhash>(
      (value) => typeof value === "string" && isBlockhash(value),
    )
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
  signedBlockhash?: Blockhash,
) {
  const [reference] = request.reference;
  if (reference !== undefined) {
    sentPayments.add({
      reference,
      signature,
      confirmed,
      ...(signedBlockhash === undefined ? {} : { blockhash: signedBlockhash }),
    });
  }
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
