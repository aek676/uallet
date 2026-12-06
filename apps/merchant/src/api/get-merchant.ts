import type { Address } from "@solana/kit";
import { queryOptions, skipToken } from "@tanstack/react-query";

import type { ApiClient } from "@repo/api-client/client";
import { ApiSessionError } from "@repo/api-client/session";
import type { Merchant } from "@repo/payments/merchant-registry";

/** Whether the logged-in account is a merchant, as the API answers. */
export type MerchantCheck =
  | { status: "merchant"; merchant: Merchant }
  /** No valid attestation in the merchant registry for the address. */
  | { status: "not-a-merchant" }
  /**
   * `expired`: the identity token can no longer open a session (24 h after
   * logging in): only logging in again helps. `unavailable`: the API, the
   * network or the registry didn't answer, or answered too often (429):
   * trying again later may.
   */
  | { status: "error"; reason: "expired" | "unavailable" };

/**
 * Opens the merchant session and reads `GET /merchant/me`: the name comes
 * from the address's attestation. Never rejects.
 *
 * A 403 has two sources: the session refused (`ApiSessionError` with
 * `not_a_merchant`, in `error.value` with no `response`) or the route itself,
 * when the attestation went away while the session lived.
 */
export async function getMerchant(
  api: ApiClient,
  address: Address,
  signal?: AbortSignal,
): Promise<MerchantCheck> {
  try {
    const { data, error, response } = await api.merchant.me.get({
      fetch: { signal },
    });

    if (error) {
      if (response) {
        return response.status === 403
          ? { status: "not-a-merchant" }
          : { status: "error", reason: "unavailable" };
      }
      const cause = error.value;
      if (cause instanceof ApiSessionError) {
        if (cause.code === "not_a_merchant")
          return { status: "not-a-merchant" };
        if (cause.status === 401) return { status: "error", reason: "expired" };
      }
      return { status: "error", reason: "unavailable" };
    }

    // The session is the address's: another one would be a bug in the API.
    if (data.address !== address) {
      return { status: "error", reason: "unavailable" };
    }
    return { status: "merchant", merchant: { address, name: data.name } };
  } catch {
    return { status: "error", reason: "unavailable" };
  }
}

/**
 * The merchant check as a query, per address. It always answers: a failed
 * check is data (`error`), and `refetch` runs it again. It never runs again on
 * its own: each attempt opens a session, which reads the registry on-chain and
 * counts against the API's rate limit.
 */
export function getMerchantQueryOptions(
  api: ApiClient | undefined,
  address: Address | undefined,
) {
  return queryOptions({
    queryKey: ["merchant", address, "me"],
    // Logged out: nothing to check.
    queryFn:
      api && address
        ? ({ signal }) => getMerchant(api, address, signal)
        : skipToken,
  });
}
