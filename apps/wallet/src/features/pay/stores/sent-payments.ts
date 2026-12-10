import type { Address, Signature } from "@solana/kit";
import { z } from "zod";

import { createSampleStore } from "@repo/payments/sample-store";
import { addressSchema, signatureSchema } from "@repo/payments/schemas";
import type { TransferRequest } from "@repo/payments/solana-pay";

/** What the student paid, as the confirmation screen showed it. */
export interface SentPaymentDetails {
  /** When it was sent, in ms since the epoch. */
  sentAt: number;
  /** In the payment token's base units, as a string: JSON has no bigint. */
  amount: string;
  /** The name attested in the merchant registry. */
  merchantName: string;
  message?: string;
}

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
  /** For the history. Missing in what older versions of the app stored. */
  details?: SentPaymentDetails;
}

const sentPaymentDetailsSchema = z.object({
  sentAt: z.number().positive(),
  amount: z.string().regex(/^\d+$/),
  merchantName: z.string(),
  message: z.string().optional(),
});

const sentPaymentSchema = z.object({
  reference: addressSchema,
  signature: signatureSchema,
  confirmed: z.boolean(),
  heightBound: z
    .string()
    .regex(/^[0-9]{1,20}$/)
    .optional(),
  // A record with unreadable details still guards the charge.
  details: sentPaymentDetailsSchema.optional().catch(undefined),
});

/** A stored payment, or `null` if it isn't one: storage is untrusted. */
export function parseSentPayment(value: unknown): SentPayment | null {
  return sentPaymentSchema.safeParse(value).data ?? null;
}

/**
 * The last payments sent from this device, so reloading `/pay` still knows
 * the charge was paid, or may have been, without waiting for the RPC. They
 * are also the history: the only payments the wallet knows about.
 */
export const sentPayments = createSampleStore<SentPayment>({
  key: "uallet:wallet:sent-payments:v1",
  limit: 50,
  parse: parseSentPayment,
});

export function recordSentPayment(
  request: Pick<TransferRequest, "reference">,
  signature: Signature,
  confirmed: boolean,
  details?: SentPaymentDetails,
) {
  const [reference] = request.reference;
  if (reference !== undefined) {
    sentPayments.add({
      reference,
      signature,
      confirmed,
      ...(details && { details }),
    });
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

/**
 * Newest first, one per transaction: a payment recorded as uncertain and
 * later as confirmed shows once, as its latest record says.
 */
export function paymentHistory(
  payments: readonly SentPayment[],
): SentPayment[] {
  const seen = new Set<Signature>();
  return payments.toReversed().filter((payment) => {
    if (seen.has(payment.signature)) return false;
    seen.add(payment.signature);
    return true;
  });
}
