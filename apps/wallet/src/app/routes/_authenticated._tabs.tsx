import { createFileRoute, Outlet } from "@tanstack/react-router";

import { BottomNav } from "#/components/bottom-nav";

/** The screens with the bottom navigation: home, history and profile. */
export const Route = createFileRoute("/_authenticated/_tabs")({
  component: TabsLayout,
});

function TabsLayout() {
  return (
    <>
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 pt-6 pb-32">
        <Outlet />
      </main>
      <BottomNav />
    </>
  );
}
