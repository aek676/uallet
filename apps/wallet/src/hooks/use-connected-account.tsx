import type { Address, TransactionSigner } from "@solana/kit";
import { createContext, type ReactNode, use, useMemo } from "react";

import type { ApiClient } from "@repo/api-client/client";
import type { IdTokenSource } from "@repo/api-client/session";
import type { WalletUser } from "@repo/embedded-wallet/types";

import { apiClient } from "#/lib/api-client";

type ConnectedAccount = {
  address: Address;
  signer: TransactionSigner;
  api: ApiClient;
  user: WalletUser;
};

const ConnectedAccountContext = createContext<ConnectedAccount | null>(null);

type ConnectedAccountProviderProps = {
  address: Address;
  signer: TransactionSigner;
  /** The user's identity token, which opens the API session. */
  identity: IdTokenSource;
  user: WalletUser;
  children: ReactNode;
};

/** The Solana account of the session, for the routes behind the login. */
export function ConnectedAccountProvider({
  address,
  signer,
  identity,
  user,
  children,
}: ConnectedAccountProviderProps) {
  const api = useMemo(
    () => apiClient({ identity, address }),
    [identity, address],
  );
  const account = useMemo(
    () => ({ address, signer, api, user }),
    [address, signer, api, user],
  );
  return (
    <ConnectedAccountContext value={account}>
      {children}
    </ConnectedAccountContext>
  );
}

/** Only inside `_authenticated` routes, which render once it's connected. */
export function useConnectedAccount(): ConnectedAccount {
  const account = use(ConnectedAccountContext);
  if (!account) {
    throw new Error("useConnectedAccount must be used inside the login gate");
  }
  return account;
}
