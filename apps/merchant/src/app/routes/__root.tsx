import { createRootRoute, Outlet } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

import { CenteredLayout } from "#/components/centered-layout";
import { DeadEndCard } from "#/components/dead-end-card";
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
  notFoundComponent: NotFound,
});

/**
 * A column the height of the screen: each layout grows into it and a lone
 * card or spinner centers itself in it (`m-auto`).
 */
function RootLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <Outlet />
      <Suspense>
        <Devtools />
      </Suspense>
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
