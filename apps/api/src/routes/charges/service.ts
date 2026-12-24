import { type Address, isAddress, type Signature } from "@solana/kit";

import {
  type ChargeAmountProblem,
  type ConceptProblem,
  findChargeAmountProblem,
  findConceptProblem,
  normalizeConcept,
} from "@repo/payments/charge";
import type { Token } from "@repo/payments/config";
import type { Merchant } from "@repo/payments/merchant-registry";
import { createReference } from "@repo/payments/reference";
import { encodeChargeLink } from "@repo/payments/solana-pay";
import {
  type PaymentRejection,
  validatePayment,
} from "@repo/payments/validate-payment";

import { chargeStatusAt } from "#/lib/charge-status";
import type { GetFinalizedTransaction } from "#/lib/solana-rpc";
import type { ChargesModel } from "#/routes/charges/model";
import type {
  ChargesRepository,
  StoredCharge,
} from "#/routes/charges/repository";

/**
 * How long a charge can be paid: long enough to scan and pay, short enough
 * that an old QR left on a screen can't be paid later. Like cancelling, it's
 * the API's own: neither stops a transaction that's already signed, so a
 * payment that lands afterwards still makes the charge paid once it's
 * reported and checked on-chain.
 */
export const CHARGE_TTL_MS = 15 * 60_000;

/**
 * The charge as the merchant sees it: the route's response. `status` adds
 * `expired`, a pending charge past `expiresAt`.
 */
type Charge = ChargesModel["charge"];

export type CreateChargeResult =
  | { ok: true; charge: Charge }
  | { ok: false; error: "invalid_amount"; reason: ChargeAmountProblem }
  | { ok: false; error: "invalid_concept"; reason: ConceptProblem };

export type GetChargeResult =
  | { ok: true; charge: Charge }
  | { ok: false; error: "charge_not_found" };

export type CancelChargeResult =
  | GetChargeResult
  | ({ ok: false } & ChargesModel["notCancellable"]);

export type ReportPaymentResult =
  | { ok: true; charge: Charge; outcome: "marked_paid" }
  | { ok: true; charge: Charge; outcome: "already_paid" }
  | {
      ok: true;
      charge: Charge;
      outcome: "not_the_payment";
      /** `null`: the RPC doesn't have the transaction (yet). */
      reason: PaymentRejection | null;
    }
  | { ok: false; error: "charge_not_found" }
  | { ok: false; error: "payment_pays_another_charge" }
  | { ok: false; error: "rpc_unavailable"; cause: unknown };

/** How many charges one page of the list has. */
export const CHARGES_PAGE_SIZE = 50;

export type ListChargesQuery = Omit<ChargesModel["listQuery"], "before"> & {
  before?: Address | undefined;
};

export type ChargesService = {
  create(
    merchant: Merchant,
    input: ChargesModel["createBody"],
  ): Promise<CreateChargeResult>;
  get(merchant: Merchant, reference: string): Promise<GetChargeResult>;
  list(
    merchant: Merchant,
    query: ListChargesQuery,
  ): Promise<ChargesModel["list"]>;
  totals(merchant: Merchant, from: Date): Promise<ChargesModel["totals"]>;
  cancel(merchant: Merchant, reference: string): Promise<CancelChargeResult>;
  reportPayment: (
    reference: string,
    signature: Signature,
  ) => Promise<ReportPaymentResult>;
};

export type ChargesServiceDeps = {
  charges: ChargesRepository;
  token: Token;
  /** The API's `/pay`, where the charge's link points (`/pay/<reference>`). */
  paymentRequestUrl: string;
  /** The payment's transaction, read at `finalized`, or `null` if not there. */
  getTransaction: GetFinalizedTransaction;
  ttlMs?: number;
  createReference?: () => Address;
};

export function createChargesService({
  charges,
  token,
  paymentRequestUrl,
  getTransaction,
  ttlMs = CHARGE_TTL_MS,
  createReference: newReference = createReference,
}: ChargesServiceDeps): ChargesService {
  // The link names only the charge: the payer's GET serves the charge and the
  // merchant's attested name, live. Amounts and dates as JSON carries them:
  // digits and ISO strings.
  function toView(charge: StoredCharge, now: Date): Charge {
    const link = encodeChargeLink(paymentRequestUrl, charge.reference);
    return {
      reference: charge.reference,
      amount: charge.amount.toString(),
      mint: charge.mint,
      ...(charge.message === null ? {} : { concept: charge.message }),
      status: chargeStatusAt(charge, now),
      createdAt: charge.created_at.toISOString(),
      expiresAt: charge.expires_at.toISOString(),
      link,
      ...(charge.paid_signature === null
        ? {}
        : { paidSignature: charge.paid_signature }),
      ...(charge.paid_at === null
        ? {}
        : { paidAt: charge.paid_at.toISOString() }),
    };
  }

  return {
    async create(merchant, input) {
      const amount = BigInt(input.amount);
      const amountProblem = findChargeAmountProblem(amount);
      if (amountProblem !== null) {
        return { ok: false, error: "invalid_amount", reason: amountProblem };
      }
      const message = normalizeConcept(input.concept);
      const conceptProblem =
        message === undefined ? null : findConceptProblem(message);
      if (conceptProblem !== null) {
        return { ok: false, error: "invalid_concept", reason: conceptProblem };
      }

      const createdAt = new Date();
      const charge: StoredCharge = {
        reference: newReference(),
        merchant: merchant.address,
        amount,
        mint: token.mint,
        message: message ?? null,
        status: "pending",
        created_at: createdAt,
        expires_at: new Date(createdAt.getTime() + ttlMs),
        paid_signature: null,
        paid_at: null,
      };
      await charges.insert(charge);
      return { ok: true, charge: toView(charge, createdAt) };
    },

    async get(merchant, reference) {
      if (!isAddress(reference))
        return { ok: false, error: "charge_not_found" };
      const charge = await charges.find(reference, merchant.address);
      if (charge === undefined) return { ok: false, error: "charge_not_found" };
      return { ok: true, charge: toView(charge, new Date()) };
    },

    async list(merchant, { from, status, before }) {
      const now = new Date();
      // One more than the page, to know whether there's another.
      const rows = await charges.list({
        merchant: merchant.address,
        from,
        status,
        before,
        now,
        limit: CHARGES_PAGE_SIZE + 1,
      });
      const page = rows.slice(0, CHARGES_PAGE_SIZE);
      const next =
        rows.length > page.length ? page.at(-1)?.reference : undefined;
      return {
        charges: page.map((charge) => toView(charge, now)),
        ...(next === undefined ? {} : { next }),
      };
    },

    async totals(merchant, from) {
      const { received, payments } = await charges.totals({
        merchant: merchant.address,
        from,
        mint: token.mint,
      });
      return { received: received.toString(), payments };
    },

    async cancel(merchant, reference) {
      if (!isAddress(reference))
        return { ok: false, error: "charge_not_found" };
      const now = new Date();
      const cancelled = await charges.cancel(reference, merchant.address, now);
      if (cancelled !== undefined) {
        return { ok: true, charge: toView(cancelled, now) };
      }

      // The update decided; this read only says why it changed nothing.
      const charge = await charges.find(reference, merchant.address);
      if (charge === undefined) return { ok: false, error: "charge_not_found" };
      const status = chargeStatusAt(charge, now);
      if (status === "pending") {
        throw new Error(
          `Charge ${reference} is pending, but cancelling it changed nothing`,
        );
      }
      return { ok: false, error: "charge_not_cancellable", status };
    },

    reportPayment: async (reference, paymentSignature) => {
      if (!isAddress(reference)) {
        return { ok: false, error: "charge_not_found" };
      }
      const charge = await charges.findByReference(reference);
      if (charge === undefined) {
        return { ok: false, error: "charge_not_found" };
      }
      // Idempotent without the RPC: a paid charge keeps its first signature.
      if (charge.status === "paid") {
        return {
          ok: true,
          charge: toView(charge, new Date()),
          outcome: "already_paid",
        };
      }

      let transaction: Awaited<ReturnType<GetFinalizedTransaction>>;
      try {
        transaction = await getTransaction(paymentSignature);
      } catch (cause) {
        return { ok: false, error: "rpc_unavailable", cause };
      }
      if (transaction === null) {
        return {
          ok: true,
          charge: toView(charge, new Date()),
          outcome: "not_the_payment",
          reason: null,
        };
      }

      // The row's own request, rebuilt: a report can't say what the payment
      // should be, only which transaction to check.
      const validation = validatePayment(
        transaction,
        {
          recipient: charge.merchant,
          amount: charge.amount,
          splToken: charge.mint,
          reference: [charge.reference],
        },
        token,
      );
      if (!validation.valid) {
        return {
          ok: true,
          charge: toView(charge, new Date()),
          outcome: "not_the_payment",
          reason: validation.reason,
        };
      }

      // From the chain, so it can be checked again; the column requires one.
      const paidAt =
        transaction.blockTime === null
          ? new Date()
          : new Date(Number(transaction.blockTime) * 1000);
      const paid = await charges.markPaid(
        charge.reference,
        paymentSignature,
        paidAt,
      );
      if (paid === "pays_another_charge") {
        return { ok: false, error: "payment_pays_another_charge" };
      }
      if (paid !== undefined) {
        return {
          ok: true,
          charge: toView(paid, paidAt),
          outcome: "marked_paid",
        };
      }

      // Another report marked it paid first: it keeps that signature.
      const current = await charges.findByReference(charge.reference);
      if (current === undefined) {
        throw new Error(
          `Charge ${reference} disappeared after marking it paid`,
        );
      }
      return {
        ok: true,
        charge: toView(current, new Date()),
        outcome: "already_paid",
      };
    },
  };
}
