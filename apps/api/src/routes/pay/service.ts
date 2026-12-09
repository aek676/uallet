import {
  type Address,
  getBase64EncodedWireTransaction,
  isAddress,
  type Signature,
} from "@solana/kit";
import type { Selectable } from "kysely";

import type { Token } from "@repo/payments/config";
import {
  findTransferRequestProblem,
  type TransferRequest,
  type TransferRequestProblem,
} from "@repo/payments/solana-pay";
import { buildPaymentTransaction } from "@repo/payments/transfer";
import type { PaymentRejection } from "@repo/payments/validate-payment";

import { chargeStatusAt } from "#/lib/charge-status";
import type { ChargesTable } from "#/lib/db/schema";
import { type FeePayer, signAsFeePayer } from "#/lib/fee-payer";
import type {
  FindMerchant,
  MerchantLookup,
  NotAMerchantReason,
} from "#/lib/merchant-lookup";
import type { GetLatestBlockhash } from "#/lib/solana-rpc";
import {
  findSponsoringProblem,
  type SponsoringProblem,
} from "#/lib/sponsorship";
import type { SponsorBudget } from "#/plugins/rate-limit";
import type { PayModel } from "#/routes/pay/model";

type StoredCharge = Selectable<ChargesTable>;

/** What this feature needs from the charges repository; `src/app.ts` passes it. */
export type ChargesByReference = {
  findByReference(reference: Address): Promise<StoredCharge | undefined>;
};

/**
 * The answer of `POST /pay/:reference`. On success `transaction` is base64,
 * signed by the fee payer and not yet by the student (`feePayer` is its
 * address, for logs). `sponsor_unavailable` is the API's own failure, never the
 * caller's: the sponsoring check refused a transaction we built
 * (`check_failed`) or the signer failed (`signing_failed`); nothing was signed
 * in the first case.
 */
export type BuildStoredPaymentResult =
  | {
      ok: true;
      request: TransferRequest;
      transaction: string;
      lastValidBlockHeight: string;
      feePayer: Address;
    }
  | { ok: false; error: "charge_not_found" }
  | {
      ok: false;
      error: "charge_not_payable";
      status: "paid" | "cancelled" | "expired";
    }
  | { ok: false; error: "invalid_charge"; reason: TransferRequestProblem }
  | {
      ok: false;
      error: "merchant_not_registered";
      merchant: Address;
      reason: NotAMerchantReason;
    }
  | { ok: false; error: "rate_limited"; retryAfter: number }
  | {
      ok: false;
      error: "rpc_unavailable";
      /** What couldn't be read: the merchant registry or the blockhash. */
      operation: "registry" | "blockhash";
      cause: unknown;
    }
  | {
      ok: false;
      error: "sponsor_unavailable";
      reason: "check_failed";
      problem: SponsoringProblem;
    }
  | {
      ok: false;
      error: "sponsor_unavailable";
      reason: "signing_failed";
      cause: unknown;
    };

export type BuildStoredPayment = (
  account: Address,
  reference: string,
) => Promise<BuildStoredPaymentResult>;

/**
 * The merchant's charge record, structurally (this feature doesn't import the
 * charges one), with its settlement. The route drops the settlement before it
 * answers a wallet.
 */
export type ReportedCharge = PayModel["paymentReport"] & {
  paidSignature?: string;
  paidAt?: string;
};

export type ReportPaymentResult =
  | { ok: true; charge: ReportedCharge; outcome: "marked_paid" }
  | { ok: true; charge: ReportedCharge; outcome: "already_paid" }
  | {
      ok: true;
      charge: ReportedCharge;
      outcome: "not_the_payment";
      reason: PaymentRejection | null;
    }
  | { ok: false; error: "charge_not_found" }
  | { ok: false; error: "payment_pays_another_charge" }
  | { ok: false; error: "rpc_unavailable"; cause: unknown };

export type ReportPayment = (
  reference: string,
  signature: Signature,
) => Promise<ReportPaymentResult>;

/**
 * Builds the payment of a stored charge and signs it as the fee payer. Cheap
 * checks come first and the global sponsor budget is spent only after all of
 * them, so a request that fails any of them never drains it; the fee payer
 * signs only what `findSponsoringProblem` accepts.
 */
export function createStoredPaymentBuilder({
  charges,
  getLatestBlockhash,
  token,
  findMerchant,
  feePayer,
  sponsorBudget,
}: {
  charges: ChargesByReference;
  getLatestBlockhash: GetLatestBlockhash;
  token: Token;
  findMerchant: FindMerchant;
  feePayer: FeePayer;
  sponsorBudget: SponsorBudget;
}): BuildStoredPayment {
  return async (account, reference) => {
    if (!isAddress(reference)) {
      return { ok: false, error: "charge_not_found" };
    }
    const charge = await charges.findByReference(reference);
    if (charge === undefined) {
      return { ok: false, error: "charge_not_found" };
    }

    const status = chargeStatusAt(charge, new Date());
    if (status !== "pending") {
      return { ok: false, error: "charge_not_payable", status };
    }

    const request: TransferRequest = {
      recipient: charge.merchant,
      amount: charge.amount,
      splToken: charge.mint,
      reference: [charge.reference],
      ...(charge.message === null ? {} : { message: charge.message }),
    };

    const problem = findTransferRequestProblem(request, {
      payer: account,
      token,
    });
    if (problem !== null) {
      return { ok: false, error: "invalid_charge", reason: problem };
    }

    const lookup = await findMerchant(charge.merchant);
    if (!lookup.ok) {
      return lookup.error === "not_a_merchant"
        ? {
            ok: false,
            error: "merchant_not_registered",
            merchant: charge.merchant,
            reason: lookup.reason,
          }
        : {
            ok: false,
            error: "rpc_unavailable",
            operation: "registry",
            cause: lookup.cause,
          };
    }

    const budget = sponsorBudget();
    if (!budget.ok) {
      return {
        ok: false,
        error: "rate_limited",
        retryAfter: budget.retryAfter,
      };
    }

    let lifetime: Awaited<ReturnType<GetLatestBlockhash>>;
    try {
      lifetime = await getLatestBlockhash();
    } catch (cause) {
      return {
        ok: false,
        error: "rpc_unavailable",
        operation: "blockhash",
        cause,
      };
    }

    const transaction = await buildPaymentTransaction({
      request,
      feePayer: feePayer.address,
      authority: account,
      token,
      lifetime,
    });

    const sponsoringProblem = findSponsoringProblem(transaction, {
      feePayer: feePayer.address,
      authority: account,
      token,
    });
    if (sponsoringProblem !== null) {
      return {
        ok: false,
        error: "sponsor_unavailable",
        reason: "check_failed",
        problem: sponsoringProblem,
      };
    }

    let signed: Awaited<ReturnType<typeof signAsFeePayer>>;
    try {
      signed = await signAsFeePayer(feePayer, transaction);
    } catch (cause) {
      return {
        ok: false,
        error: "sponsor_unavailable",
        reason: "signing_failed",
        cause,
      };
    }

    return {
      ok: true,
      request,
      transaction: getBase64EncodedWireTransaction(signed),
      lastValidBlockHeight: lifetime.lastValidBlockHeight.toString(),
      feePayer: feePayer.address,
    };
  };
}

export type ReadChargeResult =
  | { ok: true; charge: PayModel["charge"]; lookup: MerchantLookup }
  | { ok: false; error: "charge_not_found" };

export type ReadCharge = (reference: string) => Promise<ReadChargeResult>;

export function createChargeReader({
  charges,
  findMerchant,
}: {
  charges: ChargesByReference;
  findMerchant: FindMerchant;
}): ReadCharge {
  return async (reference) => {
    if (!isAddress(reference)) {
      return { ok: false, error: "charge_not_found" };
    }
    const charge = await charges.findByReference(reference);
    if (charge === undefined) {
      return { ok: false, error: "charge_not_found" };
    }

    const lookup = await findMerchant(charge.merchant);
    return {
      ok: true,
      lookup,
      charge: {
        reference: charge.reference,
        recipient: charge.merchant,
        amount: charge.amount.toString(),
        splToken: charge.mint,
        ...(lookup.ok ? { label: lookup.merchant.name } : {}),
        ...(charge.message === null ? {} : { message: charge.message }),
        status: chargeStatusAt(charge, new Date()),
        expiresAt: charge.expires_at.toISOString(),
      },
    };
  };
}
