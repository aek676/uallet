import { WALLET_CONNECTORS } from "@web3auth/no-modal";
import {
  useWeb3Auth,
  useWeb3AuthUser,
  Web3AuthProvider,
} from "@web3auth/no-modal/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { EmbeddedWalletContextProvider } from "#/react";
import type {
  EmbeddedWallet,
  EmbeddedWalletAdapter,
  IdTokenSource,
  LoginRequest,
} from "#/types";
import {
  toWeb3AuthConfig,
  type Web3AuthChain,
  type Web3AuthWalletConfig,
} from "#/web3auth/config";
import { isLoginCancelled, toLoginParams } from "#/web3auth/login";
import { toWalletSession } from "#/web3auth/session";
import {
  type SolanaAccountState,
  type SolanaWallet,
  walletSigner,
  watchSolanaAccount,
} from "#/web3auth/solana-account";
import { waitForAuthorization } from "#/web3auth/wait-for-authorization";

/**
 * The embedded wallet of MetaMask Embedded Wallets (formerly Web3Auth): email
 * and Google login, and a Solana wallet created on the first one.
 */
export function createWeb3AuthWallet(
  config: Web3AuthWalletConfig,
): EmbeddedWalletAdapter {
  const web3AuthConfig = toWeb3AuthConfig(config);

  return {
    Provider: ({ children }) => (
      <Web3AuthProvider config={web3AuthConfig}>
        <Web3AuthWallet chain={config.chain}>{children}</Web3AuthWallet>
      </Web3AuthProvider>
    ),
  };
}

/** One object, so the session's memo holds while the account connects. */
const CONNECTING: SolanaAccountState = { status: "connecting" };

/**
 * The account of `wallet`: `undefined` while not connected (`wallet` is
 * `undefined`), so the timeout only starts once logged in. What it read is
 * dropped when it stops watching, so a reconnection, even with the same
 * wallet object, starts from `connecting`.
 */
function useSolanaAccount(
  wallet: SolanaWallet | null | undefined,
  chain: Web3AuthChain,
): SolanaAccountState | undefined {
  const [result, setResult] = useState<{
    wallet: SolanaWallet | null;
    state: SolanaAccountState;
  }>();

  useEffect(() => {
    if (wallet === undefined) return undefined;
    const stop = watchSolanaAccount(
      wallet,
      (state) => setResult({ wallet, state }),
      { createSigner: walletSigner(chain) },
    );
    return () => {
      stop();
      setResult(undefined);
    };
  }, [wallet, chain]);

  if (wallet === undefined) return undefined;
  return result?.wallet === wallet ? result.state : CONNECTING;
}

function Web3AuthWallet({
  chain,
  children,
}: {
  chain: Web3AuthChain;
  children: ReactNode;
}) {
  const { web3Auth, initError, isInitialized, isConnected, connection } =
    useWeb3Auth();
  const { userInfo } = useWeb3AuthUser();
  const account = useSolanaAccount(
    isConnected ? (connection?.solanaWallet ?? null) : undefined,
    chain,
  );

  const email = userInfo?.email;
  const name = userInfo?.name;
  const user = useMemo(() => ({ email, name }), [email, name]);

  // The provider creates `web3Auth` on mount, so it's `null` only before.
  const identity = useMemo<IdTokenSource | null>(
    () =>
      web3Auth && {
        getIdToken: async () => (await web3Auth.getAuthTokenInfo()).idToken,
      },
    [web3Auth],
  );

  const session = useMemo(
    () =>
      toWalletSession({
        initError,
        isInitialized,
        isConnected,
        account,
        user,
        identity,
      }),
    [initError, isInitialized, isConnected, account, user, identity],
  );

  const login = useCallback(
    async (request: LoginRequest) => {
      if (!web3Auth) throw new Error("Web3Auth hasn't started");
      // Not `useWeb3AuthConnect().connect`: it swallows errors into its
      // `error` state and resolves `undefined`, so a failed login would look
      // like nothing happened. `connectTo` rejects. It's the first thing
      // awaited, so the popup still opens from the user's click.
      try {
        await web3Auth.connectTo(
          WALLET_CONNECTORS.AUTH,
          toLoginParams(request),
        );
        return true;
      } catch (error) {
        if (isLoginCancelled(error)) return false;
        throw error;
      }
    },
    [web3Auth],
  );

  const logout = useCallback(async () => {
    if (!web3Auth) throw new Error("Web3Auth hasn't started");
    // An API session being opened holds the SDK in `authorizing`, and
    // logging out then throws.
    await waitForAuthorization(web3Auth);
    await web3Auth.logout();
    // Reload so the next login starts from a fresh SDK. In
    // @web3auth/no-modal 11.4.3, logging in again in the same page after a
    // logout completes the Google flow but never emits CONNECTED, so the
    // login form spins forever. Only after a logout that worked: the session
    // would survive the reload.
    window.location.reload();
  }, [web3Auth]);

  const wallet = useMemo<EmbeddedWallet>(
    () => ({ session, login, logout }),
    [session, login, logout],
  );

  return (
    <EmbeddedWalletContextProvider value={wallet}>
      {children}
    </EmbeddedWalletContextProvider>
  );
}
