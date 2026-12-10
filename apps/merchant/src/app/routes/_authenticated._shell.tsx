import { createFileRoute, Outlet } from "@tanstack/react-router";

import { SidebarProvider } from "@repo/ui/components/sidebar";

import { AppHeader } from "#/components/app-header";
import { PhoneNav, SideNav } from "#/components/app-nav";

/**
 * The screens with the app's navigation: a new charge and settings. A charge
 * itself goes without it, in front of the student.
 */
export const Route = createFileRoute("/_authenticated/_shell")({
  component: ShellLayout,
});

function ShellLayout() {
  return (
    <>
      <AppHeader />
      {/* Under the header: the sidebar's own `min-h-svh` would overflow. */}
      <SidebarProvider className="min-h-0 flex-1">
        <SideNav />
        <main className="flex min-w-0 flex-1 flex-col px-4 pt-5 pb-28 sm:px-6 md:px-10 md:pt-8 md:pb-10">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Outlet />
          </div>
        </main>
      </SidebarProvider>
      <PhoneNav />
    </>
  );
}
