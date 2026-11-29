import type { Address, TransactionSigner } from "@solana/kit";
import type { ReactNode } from "react";

/** How the user logs in. Each app shows the methods it wants. */
export type LoginRequest =
  | { method: "email"; email: string }
  | { method: "google" };

export type LoginMethod = LoginRequest["method"];

/** Who the user is, as the provider tells us. For display only. */
export type WalletUser = {
  email?: string;
  name?: string;
};

/**
 * Where the user's identity token comes from: it opens the API session. The
 * same shape as `IdTokenSource` of `@repo/api-client/session`, which this
 * package doesn't depend on.
 */
export type IdTokenSource = {
  getIdToken(): Promise<string>;
};

/**
 * The wallet's session. While it's `logged-in`, `address`, `signer` and
 * `identity` keep the same references, so they can key memos and effects.
 */
export type WalletSession =
  /** The SDK is starting, or the account isn't ready yet after logging in. */
  | { status: "loading" }
  /** The SDK or the account failed to load. Reloading the page retries. */
  | { status: "error"; error: unknown }
  | { status: "logged-out" }
  | {
      status: "logged-in";
      user: WalletUser;
      address: Address;
      /** Only signs: the app sends through its own RPC. */
      signer: TransactionSigner;
      identity: IdTokenSource;
    };

export interface EmbeddedWallet {
  session: WalletSession;
  /**
   * Opens the provider's login. Call it straight from the click or submit
   * handler, with no `await` before it: browsers block popups opened later.
   *
   * Resolves `true` once the provider's login has finished, `false` if the
   * user closed it, and rejects if it failed. `true` doesn't mean `logged-in`
   * yet: the session may still be `loading` the account, and can end in
   * `error`. Follow `session` for that.
   */
  login(request: LoginRequest): Promise<boolean>;
  /**
   * Logs out. An adapter may reload the page to finish (Web3Auth does), so
   * don't count on code after it running. Rejects if it failed: the user is
   * still logged in.
   */
  logout(): Promise<void>;
}

export interface EmbeddedWalletAdapter {
  /**
   * Mounts the provider's SDK and exposes `EmbeddedWallet` to its children,
   * through `useEmbeddedWallet()` (`@repo/embedded-wallet/react`).
   */
  Provider: (props: { children: ReactNode }) => ReactNode;
}
