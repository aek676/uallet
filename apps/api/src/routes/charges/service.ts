import { type Address, isAddress } from "@solana/kit";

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
import { encodeTransactionRequest } from "@repo/payments/solana-pay";

import type { ChargesModel } from "#/routes/charges/model";
import type {
  ChargesRepository,
  StoredCharge,
} from "#/routes/charges/repository";

/**
 * How long a charge can be paid: long enough to scan and pay, short enough
 * that an old QR left on a screen can't be paid later. Like cancelling, it's
 * the API's own: neither stops a transaction that's already signed, so a
 * payment that lands afterwards still makes the charge paid (#51).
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

export type ChargesService = {
  create(
    merchant: Merchant,
    input: ChargesModel["createBody"],
  ): Promise<CreateChargeResult>;
  get(merchant: Merchant, reference: string): Promise<GetChargeResult>;
  cancel(merchant: Merchant, reference: string): Promise<CancelChargeResult>;
};

export type ChargesServiceDeps = {
  charges: ChargesRepository;
  token: Token;
  /** The API's `POST /pay`, where the charge's link points. */
  paymentRequestUrl: string;
  ttlMs?: number;
  createReference?: () => Address;
};

function statusAt(charge: StoredCharge, now: Date): Charge["status"] {
  return charge.status === "pending" && charge.expires_at <= now
    ? "expired"
    : charge.status;
}

export function createChargesService({
  charges,
  token,
  paymentRequestUrl,
  ttlMs = CHARGE_TTL_MS,
  createReference: newReference = createReference,
}: ChargesServiceDeps): ChargesService {
  // The label is the merchant's current attested name, from its session: not
  // stored, so a rename shows on every charge. Amounts and dates as JSON
  // carries them: digits and ISO strings.
  function toView(merchant: Merchant, charge: StoredCharge, now: Date): Charge {
    const link = encodeTransactionRequest(
      paymentRequestUrl,
      {
        recipient: merchant.address,
        amount: charge.amount,
        splToken: charge.mint,
        reference: [charge.reference],
        label: merchant.name,
        ...(charge.message === null ? {} : { message: charge.message }),
      },
      token.decimals,
    );
    return {
      reference: charge.reference,
      amount: charge.amount.toString(),
      mint: charge.mint,
      ...(charge.message === null ? {} : { concept: charge.message }),
      status: statusAt(charge, now),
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
      return { ok: true, charge: toView(merchant, charge, createdAt) };
    },

    async get(merchant, reference) {
      if (!isAddress(reference))
        return { ok: false, error: "charge_not_found" };
      const charge = await charges.find(reference, merchant.address);
      if (charge === undefined) return { ok: false, error: "charge_not_found" };
      return { ok: true, charge: toView(merchant, charge, new Date()) };
    },

    async cancel(merchant, reference) {
      if (!isAddress(reference))
        return { ok: false, error: "charge_not_found" };
      const now = new Date();
      const cancelled = await charges.cancel(reference, merchant.address, now);
      if (cancelled !== undefined) {
        return { ok: true, charge: toView(merchant, cancelled, now) };
      }

      // The update decided; this read only says why it changed nothing.
      const charge = await charges.find(reference, merchant.address);
      if (charge === undefined) return { ok: false, error: "charge_not_found" };
      const status = statusAt(charge, now);
      if (status === "pending") {
        throw new Error(
          `Charge ${reference} is pending, but cancelling it changed nothing`,
        );
      }
      return { ok: false, error: "charge_not_cancellable", status };
    },
  };
}
