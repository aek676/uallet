import { createFileRoute, Outlet } from "@tanstack/react-router";

import { SidebarInset, SidebarProvider } from "@repo/ui/components/sidebar";

import { AppHeader } from "#/components/app-header";
import { PhoneNav, SideNav } from "#/components/app-nav";
import { SkipLink } from "#/components/skip-link";

const MAIN_ID = "main";

export const Route = createFileRoute("/_authenticated/_shell")({
  component: ShellLayout,
});

function ShellLayout() {
  return (
    <>
      <SkipLink target={MAIN_ID} />
      <SidebarProvider className="flex-col [--header-height:calc(--spacing(16))]">
        <AppHeader />
        <div className="flex flex-1">
          <SideNav />
          <SidebarInset
            id={MAIN_ID}
            tabIndex={-1}
            className="min-w-0 px-4 pt-5 pb-28 outline-none sm:px-6 md:px-10 md:pt-8 md:pb-10"
          >
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
              <Outlet />
            </div>
          </SidebarInset>
        </div>
      </SidebarProvider>
      <PhoneNav />
    </>
  );
}
