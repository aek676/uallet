import {
  type Address,
  getBase64EncodedWireTransaction,
  isAddress,
} from "@solana/kit";
import type { Selectable } from "kysely";

import type { Token } from "@repo/payments/config";
import {
  findTransferRequestProblem,
  parseChargeQuery,
  type TransferRequest,
  TransferRequestError,
  type TransferRequestProblem,
} from "@repo/payments/solana-pay";
import { buildPaymentTransaction } from "@repo/payments/transfer";

import { chargeStatusAt } from "#/lib/charge-status";
import type { ChargesTable } from "#/lib/db/schema";
import type { FindMerchant, MerchantLookup } from "#/lib/merchant-lookup";
import type { GetLatestBlockhash } from "#/lib/solana-rpc";
import type { PayModel } from "#/routes/pay/model";

export type PaymentBuilderDeps = {
  getLatestBlockhash: GetLatestBlockhash;
  token: Token;
};

export type BuildPaymentResult =
  | { ok: true; request: TransferRequest; transaction: string }
  | { ok: false; error: "invalid_charge"; reason: string }
  | { ok: false; error: "rpc_unavailable"; cause: unknown };

export type BuildPayment = (
  account: Address,
  charge: URLSearchParams,
) => Promise<BuildPaymentResult>;

type StoredCharge = Selectable<ChargesTable>;

/** What this feature needs from the charges repository; `src/app.ts` passes it. */
export type ChargesByReference = {
  findByReference(reference: Address): Promise<StoredCharge | undefined>;
};

type CompiledPayment =
  | { ok: true; request: TransferRequest; transaction: string }
  | { ok: false; error: "rpc_unavailable"; cause: unknown };

/** The last step both builders share: a blockhash, the transaction, base64. */
async function compilePayment(
  account: Address,
  request: TransferRequest,
  { getLatestBlockhash, token }: PaymentBuilderDeps,
): Promise<CompiledPayment> {
  let lifetime: Awaited<ReturnType<GetLatestBlockhash>>;
  try {
    lifetime = await getLatestBlockhash();
  } catch (cause) {
    return { ok: false, error: "rpc_unavailable", cause };
  }

  const transaction = await buildPaymentTransaction({
    request,
    payer: account,
    token,
    lifetime,
  });
  return {
    ok: true,
    request,
    transaction: getBase64EncodedWireTransaction(transaction),
  };
}

export function createPaymentBuilder({
  getLatestBlockhash,
  token,
}: PaymentBuilderDeps): BuildPayment {
  const deps = { getLatestBlockhash, token };
  return async (account, charge) => {
    let request: TransferRequest;
    try {
      request = parseChargeQuery(charge, token.decimals);
    } catch (error) {
      if (error instanceof TransferRequestError) {
        return { ok: false, error: "invalid_charge", reason: error.message };
      }
      throw error;
    }

    const problem = findTransferRequestProblem(request, {
      payer: account,
      token,
    });
    if (problem !== null) {
      return { ok: false, error: "invalid_charge", reason: problem };
    }

    return compilePayment(account, request, deps);
  };
}

export type BuildStoredPaymentResult =
  | { ok: true; request: TransferRequest; transaction: string }
  | { ok: false; error: "charge_not_found" }
  | {
      ok: false;
      error: "charge_not_payable";
      status: "paid" | "cancelled" | "expired";
    }
  | { ok: false; error: "invalid_charge"; reason: TransferRequestProblem }
  | { ok: false; error: "rpc_unavailable"; cause: unknown };

export type BuildStoredPayment = (
  account: Address,
  reference: string,
) => Promise<BuildStoredPaymentResult>;

export function createStoredPaymentBuilder({
  charges,
  getLatestBlockhash,
  token,
}: {
  charges: ChargesByReference;
  getLatestBlockhash: GetLatestBlockhash;
  token: Token;
}): BuildStoredPayment {
  const deps = { getLatestBlockhash, token };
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

    return compilePayment(account, request, deps);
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
