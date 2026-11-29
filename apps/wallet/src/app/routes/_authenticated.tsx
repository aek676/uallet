import { createFileRoute, Outlet } from "@tanstack/react-router";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
import type { WalletSession } from "@repo/embedded-wallet/types";

import { LoadErrorScreen } from "#/components/load-error-screen";
import { LoadingScreen } from "#/components/loading-screen";
import { LoginForm } from "#/features/auth/components/login-form";
import { ConnectedAccountProvider } from "#/hooks/use-connected-account";
import { useWarmApiSession } from "#/hooks/use-warm-api-session";

/**
 * The login gate of every screen. It renders the login form in place of the
 * route instead of redirecting to a login route: the embedded wallet's
 * session comes from hooks and initializes asynchronously, and this way the
 * URL (a `/pay` deep link, say) is still there after logging in, with no
 * `?redirect=` to keep. Login is a popup, so the page never leaves.
 */
export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { session } = useEmbeddedWallet();

  if (session.status === "error") return <LoadErrorScreen />;
  if (session.status === "loading") return <LoadingScreen />;
  if (session.status === "logged-out") return <LoginForm />;
  return <ConnectedLayout session={session} />;
}

type LoggedIn = Extract<WalletSession, { status: "logged-in" }>;

function ConnectedLayout({
  session: { address, signer, identity, user },
}: {
  session: LoggedIn;
}) {
  useWarmApiSession(identity, address);

  return (
    <ConnectedAccountProvider
      address={address}
      signer={signer}
      identity={identity}
      user={user}
    >
      <div className="flex w-full max-w-sm flex-col gap-4">
        <Outlet />
      </div>
    </ConnectedAccountProvider>
  );
}
