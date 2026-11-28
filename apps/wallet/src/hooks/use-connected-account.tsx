import type { Address, TransactionSigner } from "@solana/kit";
import { createContext, type ReactNode, use, useMemo } from "react";

import type { ApiClient } from "@repo/api-client/client";
import type { IdTokenSource } from "@repo/api-client/session";

import { apiClient } from "#/lib/api-client";

type ConnectedAccount = {
  address: Address;
  signer: TransactionSigner;
  api: ApiClient;
};

const ConnectedAccountContext = createContext<ConnectedAccount | null>(null);

type ConnectedAccountProviderProps = {
  address: Address;
  signer: TransactionSigner;
  /** The user's identity token, which opens the API session. */
  identity: IdTokenSource;
  children: ReactNode;
};

/** The Solana account of the session, for the routes behind the login. */
export function ConnectedAccountProvider({
  address,
  signer,
  identity,
  children,
}: ConnectedAccountProviderProps) {
  const account = useMemo(
    () => ({ address, signer, api: apiClient({ identity, address }) }),
    [address, signer, identity],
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
