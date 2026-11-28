import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useWeb3Auth } from "@web3auth/no-modal/react";
import { useMemo } from "react";

import type { IdTokenSource } from "@repo/api-client/session";

import { LoadErrorScreen } from "#/components/load-error-screen";
import { LoadingScreen } from "#/components/loading-screen";
import { LoginForm } from "#/features/auth/components/login-form";
import { ConnectedAccountProvider } from "#/hooks/use-connected-account";
import { useSolanaAccount } from "#/hooks/use-solana-account";
import { useWarmApiSession } from "#/hooks/use-warm-api-session";

/**
 * The login gate of every screen. It renders the login form in place of the
 * route instead of redirecting to a login route: Web3Auth's state comes from
 * hooks and initializes asynchronously, and this way the URL (a `/pay` deep
 * link, say) is still there after logging in, with no `?redirect=` to keep.
 * Login is a popup, so the page never leaves.
 */
export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { web3Auth, isInitialized, initError, isConnected } = useWeb3Auth();

  if (initError) {
    return <LoadErrorScreen />;
  }

  // The provider creates `web3Auth` on mount, so it's never `null` here: the
  // check only narrows the type, once, for every screen behind the login.
  if (!isInitialized || !web3Auth) {
    return <LoadingScreen />;
  }

  if (!isConnected) {
    return <LoginForm />;
  }

  return <ConnectedLayout web3Auth={web3Auth} />;
}

type Web3Auth = NonNullable<ReturnType<typeof useWeb3Auth>["web3Auth"]>;

function ConnectedLayout({ web3Auth }: { web3Auth: Web3Auth }) {
  const account = useSolanaAccount();
  // Stable, since it keys the API client and the session warm-up. The
  // embedded wallet adapter will provide it (#16).
  const identity = useMemo<IdTokenSource>(
    () => ({
      getIdToken: async () => (await web3Auth.getAuthTokenInfo()).idToken,
    }),
    [web3Auth],
  );
  useWarmApiSession(
    identity,
    account.status === "connected" ? account.address : undefined,
  );

  if (account.status === "error") {
    return <LoadErrorScreen />;
  }

  if (account.status === "connecting") {
    return <LoadingScreen />;
  }

  return (
    <ConnectedAccountProvider
      address={account.address}
      signer={account.signer}
      identity={identity}
    >
      <div className="flex w-full max-w-sm flex-col gap-4">
        <Outlet />
      </div>
    </ConnectedAccountProvider>
  );
}
