import type { Address } from "@solana/kit";
import { useClient } from "@solana/react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { isApiError, unwrap } from "@repo/api-client/errors";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { addressSchema } from "@repo/payments/schemas";
import { findTransferRequestProblem } from "@repo/payments/solana-pay";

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
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";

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

/**
 * `GET /pay/:reference` with the payer's session: the charge, parsed. A body
 * that isn't one rejects with a `ZodError`.
 */
export const getCharge = ({
  api,
  reference,
  signal,
}: {
  api: ApiClient;
  reference: Address;
  signal?: AbortSignal;
}) =>
  api
    .pay({ reference })
    .get({ fetch: { signal } })
    .then(unwrap)
    .then((data) => chargeResponseSchema.parse(data));

/**
 * Why `getCharge` failed. A 404 is final; an answer that isn't a charge too.
 * Anything else (no response, 401, 429, 5xx) may work if tried again, by hand.
 */
function chargeFailureOf(error: unknown): ChargeLoadResult {
  if (error instanceof z.ZodError) {
    return { ok: false, retryable: false, problem: "invalid" };
  }
  return isApiError(error) && error.status === 404
    ? { ok: false, retryable: false, problem: "not-found" }
    : apiUnavailable();
}

/**
 * Loads the charge behind `link` and its merchant from the chain: the API's
 * `GET`, then the wallet's RPC, and checks it can be paid. Never rejects.
 */
export async function loadPayableCharge(
  link: PaymentLink,
  deps: LoadChargeDeps,
): Promise<ChargeLoadResult> {
  const { reference } = link;
  const { api, payer, signal } = deps;
  let charge: z.infer<typeof chargeResponseSchema>;
  try {
    charge = await getCharge({ api, reference, signal });
  } catch (error) {
    return chargeFailureOf(error);
  }

  if (charge.reference !== reference || BigInt(charge.amount) <= 0n) {
    return { ok: false, retryable: false, problem: "invalid" };
  }

  // Terminal before the registry: no RPC read for a charge that can't be paid.
  if (charge.status !== "pending") {
    return { ok: false, retryable: false, problem: charge.status };
  }

  const request: ChargeRequest = {
    recipient: charge.recipient,
    amount: BigInt(charge.amount),
    splToken: charge.splToken,
    reference: [charge.reference],
    ...(charge.message === undefined ? {} : { message: charge.message }),
  };
  const problem = findTransferRequestProblem(request, {
    payer,
    token: PAYMENT_TOKEN,
  });
  if (problem !== null) return { ok: false, retryable: false, problem };

  return verifiedCharge(request, link, deps);
}

/**
 * The charge behind `link` as a query. It always answers: a failed load is
 * data (`ChargeLoadResult`), and `refetch` tries again. It isn't kept once
 * nobody watches it (`gcTime: 0`): paying a link again reads the charge again.
 */
export function getChargeQueryOptions(
  link: PaymentLink,
  deps: Omit<LoadChargeDeps, "signal">,
) {
  return queryOptions({
    queryKey: ["wallet", deps.payer, "charges", link.reference],
    queryFn: ({ signal }) => loadPayableCharge(link, { ...deps, signal }),
    gcTime: 0,
  });
}

/** The charge behind `link`, loaded once for the connected account. */
export function useCharge(link: PaymentLink) {
  const { api, address } = useConnectedAccount();
  const { rpc } = useClient<SolanaClient>();
  return useQuery(getChargeQueryOptions(link, { api, rpc, payer: address }));
}
