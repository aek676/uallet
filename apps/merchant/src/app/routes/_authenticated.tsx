import { createFileRoute, Outlet } from "@tanstack/react-router";

import { CenteredLayout } from "#/components/centered-layout";
import { LoadErrorCard } from "#/components/load-error-card";
import { LoadingScreen } from "#/components/loading-screen";
import { RouteErrorPage } from "#/components/route-error-screen";
import { AccessError } from "#/features/auth/components/access-error";
import { LoginScreen } from "#/features/auth/components/login-screen";
import { NotAMerchant } from "#/features/auth/components/not-a-merchant";
import { useMerchantAccess } from "#/hooks/use-merchant-access";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
  errorComponent: RouteErrorPage,
});

function AuthenticatedLayout() {
  const access = useMerchantAccess();

  if (access.status === "loading" || access.status === "checking") {
    return (
      <main className="flex flex-1 flex-col">
        <LoadingScreen />
      </main>
    );
  }
  if (access.status === "logged-out") return <LoginScreen />;
  if (access.status === "merchant") return <Outlet />;

  return (
    <CenteredLayout>
      {access.status === "wallet-error" && <LoadErrorCard />}
      {access.status === "not-a-merchant" && (
        <NotAMerchant address={access.address} onCheckAgain={access.retry} />
      )}
      {access.status === "error" && (
        <AccessError reason={access.reason} onRetry={access.retry} />
      )}
    </CenteredLayout>
  );
}
