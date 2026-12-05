import type { Address } from "@solana/kit";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import type { ApiClient } from "@repo/api-client/client";
import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
import type { Merchant } from "@repo/payments/merchant-registry";

import { apiClient } from "#/lib/api-client";
import { loadMerchant, type MerchantCheck } from "#/utils/load-merchant";

/** Who is using the app: the embedded wallet's session, then the API's check. */
export type MerchantAccess =
  /** The embedded wallet is starting. */
  | { status: "loading" }
  /** The embedded wallet failed to load: reloading the page retries. */
  | { status: "wallet-error" }
  | { status: "logged-out" }
  /** Logged in; the API is checking the registry. */
  | { status: "checking"; address: Address }
  | (MerchantCheck & {
      address: Address;
      retry: () => void;
      /** The client of the merchant's session, for the merchant's routes. */
      api: ApiClient;
    });

const MerchantAccessContext = createContext<MerchantAccess | null>(null);

type Result = { address: Address; attempt: number; check: MerchantCheck };

/**
 * Checks, once per login, whether the logged-in account is a registered
 * merchant. Above the router: the header shows the merchant's name and the
 * login gate decides the screen from it. Never retries on its own: each
 * attempt opens a session, which reads the registry on-chain and counts
 * against the API's rate limit.
 */
export function MerchantAccessProvider({ children }: { children: ReactNode }) {
  const { session } = useEmbeddedWallet();
  const loggedIn = session.status === "logged-in" ? session : undefined;
  // Stable while logged in, so they key the client and the check.
  const address = loggedIn?.address;
  const identity = loggedIn?.identity;

  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>();

  const api = useMemo(
    () => (address && identity ? apiClient({ address, identity }) : undefined),
    [address, identity],
  );

  useEffect(() => {
    if (!api || !address) return undefined;
    const controller = new AbortController();
    void loadMerchant(api, address, controller.signal).then((check) => {
      if (!controller.signal.aborted) setResult({ address, attempt, check });
    });
    return () => controller.abort();
  }, [api, address, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const access = useMemo<MerchantAccess>(() => {
    if (session.status === "loading") return { status: "loading" };
    if (session.status === "error") return { status: "wallet-error" };
    if (session.status === "logged-out") return { status: "logged-out" };
    // A result for another account or an earlier attempt is stale.
    const current =
      result?.address === session.address && result.attempt === attempt
        ? result
        : undefined;
    if (current === undefined || api === undefined) {
      return { status: "checking", address: session.address };
    }
    return {
      ...current.check,
      address: session.address,
      retry,
      api,
    };
  }, [session, result, attempt, retry, api]);

  return (
    <MerchantAccessContext value={access}>{children}</MerchantAccessContext>
  );
}

export function useMerchantAccess(): MerchantAccess {
  const access = use(MerchantAccessContext);
  if (!access) {
    throw new Error(
      "useMerchantAccess must be used inside MerchantAccessProvider",
    );
  }
  return access;
}

/** Only inside `_authenticated` routes, which render once it's a merchant. */
export function useMerchant(): Merchant {
  const access = useMerchantAccess();
  if (access.status !== "merchant") {
    throw new Error("useMerchant must be used inside the login gate");
  }
  return access.merchant;
}

/** The API client of the merchant's session, for the merchant's routes. */
export function useMerchantApi(): ApiClient {
  const access = useMerchantAccess();
  if (access.status !== "merchant") {
    throw new Error("useMerchantApi must be used inside the login gate");
  }
  return access.api;
}
