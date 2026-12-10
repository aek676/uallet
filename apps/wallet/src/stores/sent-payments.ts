import type { Address, Signature } from "@solana/kit";
import { z } from "zod";

import { createSampleStore } from "@repo/payments/sample-store";
import { addressSchema, signatureSchema } from "@repo/payments/schemas";
import type { TransferRequest } from "@repo/payments/solana-pay";

/** What the student paid, as the confirmation screen showed it. */
export interface SentPaymentDetails {
  /**
   * The account that paid: students share devices, and the history shows
   * only the connected account's payments.
   */
  payer: Address;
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
  /**
   * For an unconfirmed attempt that a later check found didn't land
   * (`resolveSentPayment`): the money didn't move, and it never will.
   */
  outcome?: NotPaidOutcome;
  /** For the history. Missing in what older versions of the app stored. */
  details?: SentPaymentDetails;
}

export type NotPaidOutcome = "failed" | "expired";

/** The largest time a `Date` holds: `formatDay` throws past it. */
const MAX_DATE_MS = 8.64e15;

const sentPaymentDetailsSchema = z.object({
  payer: addressSchema,
  sentAt: z.number().positive().max(MAX_DATE_MS),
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
  outcome: z.enum(["failed", "expired"]).optional(),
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
 * are also the history: the only payments the wallet knows about. One record
 * per transaction: recording it again replaces it.
 */
export const sentPayments = createSampleStore<SentPayment>({
  key: "uallet:wallet:sent-payments:v1",
  limit: 50,
  parse: parseSentPayment,
  identity: (payment) => payment.signature,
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

// The three below change one field of the stored record, not of `sent`:
// another tab may have recorded how it ended meanwhile.

/** Records `heightBound` for `sent`: the latest record for its charge. */
export function recordHeightBound(sent: SentPayment, heightBound: bigint) {
  sentPayments.update(sent, (latest) => ({
    ...latest,
    heightBound: heightBound.toString(),
  }));
}

/**
 * Records that an attempt recorded as unknown landed, so the history stops
 * calling it unconfirmed.
 */
export function recordLanded(sent: SentPayment) {
  sentPayments.update(sent, (latest) => ({ ...latest, confirmed: true }));
}

/**
 * Records that an attempt recorded as unknown didn't land and never will:
 * the charge can be paid again, and the history says nothing was taken.
 */
export function recordNotPaid(sent: SentPayment, outcome: NotPaidOutcome) {
  sentPayments.update(sent, (latest) => ({ ...latest, outcome }));
}

export function findSentPayment(
  payments: readonly SentPayment[],
  request: Pick<TransferRequest, "reference">,
): SentPayment | null {
  const [reference] = request.reference;
  const forCharge = payments.filter(
    (payment) => payment.reference === reference,
  );
  // One that may have paid wins over one recorded later as not paid.
  return (
    forCharge.findLast((payment) => payment.outcome === undefined) ??
    forCharge.at(-1) ??
    null
  );
}

/** A payment the history can show: what was paid, and by whom. */
export type HistoryPayment = SentPayment & { details: SentPaymentDetails };

/**
 * `payer`'s payments, newest sent first, one per transaction: a payment
 * recorded as uncertain and later as confirmed shows once, as its latest
 * record says. Records without details are left out: nothing says whose
 * they are.
 */
export function paymentHistory(
  payments: readonly SentPayment[],
  payer: Address,
): HistoryPayment[] {
  const seen = new Set<Signature>();
  return payments
    .toReversed()
    .filter((payment) => {
      if (seen.has(payment.signature)) return false;
      seen.add(payment.signature);
      return true;
    })
    .filter(
      (payment): payment is HistoryPayment => payment.details?.payer === payer,
    )
    .toSorted((a, b) => b.details.sentAt - a.details.sentAt);
}
