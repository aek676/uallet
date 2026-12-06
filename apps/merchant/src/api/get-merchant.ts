import type { Address } from "@solana/kit";
import { queryOptions, skipToken } from "@tanstack/react-query";

import type { ApiClient } from "@repo/api-client/client";
import { isApiError, unwrap } from "@repo/api-client/errors";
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
 * from the address's attestation.
 */
export const getMerchant = ({
  api,
  signal,
}: {
  api: ApiClient;
  signal?: AbortSignal;
}) => api.merchant.me.get({ fetch: { signal } }).then(unwrap);

/** `GET /merchant/me`'s answer for `address`, as a check. */
export function merchantCheckFromData(
  address: Address,
  data: { address: string; name: string },
): MerchantCheck {
  // The session is the address's: another one would be a bug in the API.
  return data.address === address
    ? { status: "merchant", merchant: { address, name: data.name } }
    : { status: "error", reason: "unavailable" };
}

/**
 * Why `getMerchant` failed, as a check. A 403 has two sources: the session
 * refused (`ApiSessionError` with `not_a_merchant`, the `cause` of an
 * `ApiError` without a status) or the route itself, when the attestation went
 * away while the session lived.
 */
export function merchantCheckFromError(error: unknown): MerchantCheck {
  if (!isApiError(error)) return { status: "error", reason: "unavailable" };
  if (error.status === 403) return { status: "not-a-merchant" };
  const { cause } = error;
  if (error.status === undefined && cause instanceof ApiSessionError) {
    if (cause.code === "not_a_merchant") return { status: "not-a-merchant" };
    if (cause.status === 401) return { status: "error", reason: "expired" };
  }
  return { status: "error", reason: "unavailable" };
}

/**
 * The merchant check as a query, per address. A failed check is the query's
 * error (`merchantCheckFromError`), and `refetch` runs it again. It never
 * runs again on its own: each attempt opens a session, which reads the
 * registry on-chain and counts against the API's rate limit.
 *
 * It has no `useX` hook, unlike the other queries: it is the query that opens
 * the login gate. The client the hooks need only exists once the check passes
 * (`useMerchantApi` throws before), only `MerchantAccessProvider` runs it, and
 * `useMerchant()` is already the hook for the checked merchant.
 */
export const getMerchantQueryOptions = (
  api: ApiClient | undefined,
  address: Address | undefined,
) =>
  queryOptions({
    queryKey: ["merchant", address, "me"],
    // Logged out: nothing to check.
    queryFn:
      api && address ? ({ signal }) => getMerchant({ api, signal }) : skipToken,
  });
