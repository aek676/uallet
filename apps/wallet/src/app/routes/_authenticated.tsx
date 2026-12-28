import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
import type { WalletSession } from "@repo/embedded-wallet/types";

import { LoadErrorScreen } from "#/components/load-error-screen";
import { LoadingScreen } from "#/components/loading-screen";
import { ENV } from "#/config/env";
import { LoginScreen } from "#/features/auth/components/login-screen";
import { StudentGate } from "#/features/auth/components/student-gate";
import { ConnectedAccountProvider } from "#/hooks/use-connected-account";
import { useWarmApiSession } from "#/hooks/use-warm-api-session";
import { apiClient } from "#/lib/api-client";

/**
 * The login gate of every screen. It renders the login in place of the route
 * instead of redirecting to a login route: the session is only known after
 * asking, and this way the URL (a `/pay` deep link, say) is still there after
 * logging in, with no `?redirect=` to keep. The embedded wallet's login is a
 * popup, and the passkey's a prompt, so the page never leaves.
 */
export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return ENV.passkeyWallet ? (
    <StudentGate>
      <Outlet />
    </StudentGate>
  ) : (
    <EmbeddedWalletGate />
  );
}

function EmbeddedWalletGate() {
  const { session } = useEmbeddedWallet();

  if (session.status === "error") return <LoadErrorScreen />;
  if (session.status === "loading") return <LoadingScreen />;
  if (session.status === "logged-out") return <LoginScreen />;
  return <ConnectedLayout session={session} />;
}

type LoggedIn = Extract<WalletSession, { status: "logged-in" }>;

function ConnectedLayout({
  session: { address, signer, identity, user },
}: {
  session: LoggedIn;
}) {
  const wallet = useEmbeddedWallet();
  const logout = useCallback(() => wallet.logout(), [wallet]);
  const payer = useMemo(
    () => ({ signer, api: apiClient({ identity, address }) }),
    [signer, identity, address],
  );
  useWarmApiSession(identity, address);

  return (
    <ConnectedAccountProvider
      address={address}
      user={user}
      logout={logout}
      payer={payer}
    >
      <Outlet />
    </ConnectedAccountProvider>
  );
}
