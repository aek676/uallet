import type { Address, TransactionSigner } from "@solana/kit";
import { createContext, type ReactNode, use, useMemo } from "react";

import type { ApiClient } from "@repo/api-client/client";
import type { WalletUser } from "@repo/embedded-wallet/types";

/** What paying needs. */
export type Payer = {
  signer: TransactionSigner;
  /** The API client with the account's session. */
  api: ApiClient;
};

type ConnectedAccount = {
  address: Address;
  user: WalletUser;
  logout: () => Promise<void>;
  /** `null`: this account can't pay yet (the passkey wallet, #107). */
  payer: Payer | null;
};

const ConnectedAccountContext = createContext<ConnectedAccount | null>(null);

type ConnectedAccountProviderProps = ConnectedAccount & {
  children: ReactNode;
};

export function ConnectedAccountProvider({
  address,
  user,
  logout,
  payer,
  children,
}: ConnectedAccountProviderProps) {
  const account = useMemo(
    () => ({ address, user, logout, payer }),
    [address, user, logout, payer],
  );
  return (
    <ConnectedAccountContext value={account}>
      {children}
    </ConnectedAccountContext>
  );
}

export function useConnectedAccount(): ConnectedAccount {
  const account = use(ConnectedAccountContext);
  if (!account) {
    throw new Error("useConnectedAccount must be used inside the login gate");
  }
  return account;
}

/** For the screens that pay: only shown to an account that can. */
export function usePayer(): Payer {
  const { payer } = useConnectedAccount();
  if (!payer) {
    throw new Error("usePayer must be used with an account that can pay");
  }
  return payer;
}
