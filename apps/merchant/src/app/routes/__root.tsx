import { createRootRoute, Outlet } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

import { CenteredLayout } from "#/components/centered-layout";
import { DeadEndCard } from "#/components/dead-end-card";
import { RouteErrorPage } from "#/components/route-error-screen";
import { useFocusOnNavigation } from "#/hooks/use-focus-on-navigation";
import { m } from "#/paraglide/messages.js";

const Devtools = import.meta.env.DEV
  ? lazy(async () => {
      const [{ TanStackDevtools }, { TanStackRouterDevtoolsPanel }] =
        await Promise.all([
          import("@tanstack/react-devtools"),
          import("@tanstack/react-router-devtools"),
        ]);
      const plugins = [
        { name: "TanStack Router", render: <TanStackRouterDevtoolsPanel /> },
      ];
      return { default: () => <TanStackDevtools plugins={plugins} /> };
    })
  : () => null;

export const Route = createRootRoute({
  component: RootLayout,
  errorComponent: RootError,
  notFoundComponent: NotFound,
});

function RootLayout() {
  useFocusOnNavigation();

  return (
    <div className="flex min-h-svh flex-col [&_main_h1:focus]:outline-none [&_main:focus]:outline-none">
      <Outlet />
      <Suspense>
        <Devtools />
      </Suspense>
    </div>
  );
}

function RootError() {
  return (
    <div className="flex min-h-svh flex-col">
      <RouteErrorPage />
    </div>
  );
}

function NotFound() {
  return (
    <CenteredLayout>
      <DeadEndCard
        title={m.not_found_title()}
        description={m.merchant_not_found_description()}
      />
    </CenteredLayout>
  );
}
