import { createFileRoute, Outlet } from "@tanstack/react-router";

import { LoadErrorScreen } from "#/components/load-error-screen";
import { LoadingScreen } from "#/components/loading-screen";
import { AccessError } from "#/features/auth/components/access-error";
import { LoginForm } from "#/features/auth/components/login-form";
import { NotAMerchant } from "#/features/auth/components/not-a-merchant";
import { MetricsCard } from "#/features/metrics/components/metrics-card";
import { useMerchantAccess } from "#/hooks/use-merchant-access";

/**
 * The login gate of every screen: only a registered merchant gets past it.
 * It renders the login form in place of the route instead of redirecting to
 * a login route: the embedded wallet's session comes from hooks and
 * initializes asynchronously, and this way the URL (a charge, after a
 * reload) is still there after logging in, with no `?redirect=` to keep.
 */
export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const access = useMerchantAccess();

  if (access.status === "wallet-error") return <LoadErrorScreen />;
  if (access.status === "loading" || access.status === "checking") {
    return <LoadingScreen />;
  }
  if (access.status === "logged-out") return <LoginForm />;
  if (access.status === "not-a-merchant") {
    return (
      <NotAMerchant address={access.address} onCheckAgain={access.retry} />
    );
  }
  if (access.status === "error") {
    return <AccessError reason={access.reason} onRetry={access.retry} />;
  }
  return (
    <>
      <Outlet />
      <MetricsCard />
    </>
  );
}
