import type { Address } from "@solana/kit";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { addressSchema } from "@repo/payments/schemas";
import {
  findTransferRequestProblem,
  type TransferRequest,
} from "@repo/payments/solana-pay";

import {
  type AccountRpc,
  readMerchantOnChain,
} from "#/features/pay/utils/merchant-attestation";
import type {
  ChargeLoadFailure,
  ChargeProblem,
  ChargeRequest,
  PayableCharge,
  PaymentLink,
} from "#/features/pay/utils/payable-charge";

export type ChargeLoadResult =
  | { ok: true; charge: PayableCharge }
  | { ok: false; retryable: false; problem: ChargeProblem }
  | { ok: false; retryable: true; problem: ChargeLoadFailure };

export type LoadChargeDeps = {
  api: ApiClient;
  rpc: AccountRpc;
  payer: Address;
  signal?: AbortSignal;
};

/** `GET /pay/:reference`: the API's charge, as untrusted as any response. */
const chargeResponseSchema = z.object({
  reference: addressSchema,
  recipient: addressSchema,
  amount: z.string().regex(/^[0-9]{1,18}$/),
  splToken: addressSchema,
  message: z.string().optional(),
  status: z.enum(["pending", "paid", "cancelled", "expired"]),
});

/** The charge as shown and paid: its label never leaves this function. */
function withoutLabel(request: TransferRequest): ChargeRequest {
  return {
    recipient: request.recipient,
    amount: request.amount,
    splToken: request.splToken,
    reference: request.reference,
    ...(request.message === undefined ? {} : { message: request.message }),
  };
}

function apiUnavailable(): ChargeLoadResult {
  return { ok: false, retryable: true, problem: "api-unavailable" };
}

/**
 * Checks that `merchant` is registered before the charge reaches the
 * confirmation, and reads its verified name from the chain.
 */
async function verifiedCharge(
  request: ChargeRequest,
  link: PaymentLink,
  { rpc, signal }: Pick<LoadChargeDeps, "rpc" | "signal">,
): Promise<ChargeLoadResult> {
  const read = await readMerchantOnChain(rpc, request.recipient, signal);
  if (read.status === "registered") {
    return { ok: true, charge: { request, merchant: read.merchant, link } };
  }
  return read.status === "unavailable"
    ? { ok: false, retryable: true, problem: "registry-unavailable" }
    : { ok: false, retryable: false, problem: "merchant-not-registered" };
}

async function loadChargeLink(
  link: Extract<PaymentLink, { kind: "charge-link" }>,
  deps: LoadChargeDeps,
): Promise<ChargeLoadResult> {
  const { reference } = link;
  const { api, payer, signal } = deps;
  let data: unknown;
  try {
    const result = await api.pay({ reference }).get({ fetch: { signal } });
    if (result.error) {
      // No response: the API or its session didn't answer. 401 and 429 come
      // here too: trying again, by hand, may work.
      if (!result.response) return apiUnavailable();
      return result.error.status === 404
        ? { ok: false, retryable: false, problem: "not-found" }
        : apiUnavailable();
    }
    data = result.data;
  } catch {
    return apiUnavailable();
  }

  const parsed = chargeResponseSchema.safeParse(data);
  if (!parsed.success)
    return { ok: false, retryable: false, problem: "invalid" };
  const charge = parsed.data;
  if (charge.reference !== reference || BigInt(charge.amount) <= 0n) {
    return { ok: false, retryable: false, problem: "invalid" };
  }

  // Terminal before the registry: no RPC read for a charge that can't be paid.
  if (charge.status !== "pending") {
    return { ok: false, retryable: false, problem: charge.status };
  }

  const request = withoutLabel({
    recipient: charge.recipient,
    amount: BigInt(charge.amount),
    splToken: charge.splToken,
    reference: [charge.reference],
    ...(charge.message === undefined ? {} : { message: charge.message }),
  });
  const problem = findTransferRequestProblem(request, {
    payer,
    token: PAYMENT_TOKEN,
  });
  if (problem !== null) return { ok: false, retryable: false, problem };

  return verifiedCharge(request, link, deps);
}

/**
 * Loads the charge behind `link` and its merchant from the chain: the short
 * link through the API's `GET`, the long one from its own query, and both
 * through the wallet's RPC. Never rejects.
 */
export async function loadCharge(
  link: PaymentLink,
  deps: LoadChargeDeps,
): Promise<ChargeLoadResult> {
  if (link.kind === "charge-link") {
    return loadChargeLink(link, deps);
  }
  return verifiedCharge(withoutLabel(link.request), link, deps);
}
