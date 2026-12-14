import { address } from "@solana/kit";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { useFocusOnNavigation } from "#/hooks/use-focus-on-navigation";

const REFERENCE = address("11111111111111111111111111111111");

function Root() {
  useFocusOnNavigation();
  return (
    <>
      <nav>
        <Link to="/">Home</Link>
        <Link to="/settings">Settings</Link>
        <Link to="/charges/$reference" params={{ reference: REFERENCE }}>
          Charge
        </Link>
      </nav>
      <Outlet />
    </>
  );
}

function renderApp() {
  const rootRoute = createRootRoute({ component: Root });
  const routeTree = rootRoute.addChildren([
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/",
      component: () => (
        <main>
          <h1>Home</h1>
        </main>
      ),
    }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/settings",
      component: () => (
        <main>
          <h1>Settings</h1>
        </main>
      ),
    }),
    // A screen still loading: no heading yet.
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/charges/$reference",
      component: () => <main>Loading…</main>,
    }),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("useFocusOnNavigation", () => {
  it("leaves the focus alone on the first load", async () => {
    const screen = await renderApp();

    await expect
      .element(screen.getByRole("heading", { name: "Home" }))
      .toBeVisible();
    expect(document.activeElement).toBe(document.body);
  });

  it("focuses the new screen's heading", async () => {
    const screen = await renderApp();

    await screen.getByRole("link", { name: "Settings" }).click();

    const heading = screen.getByRole("heading", { name: "Settings" });
    await expect.element(heading).toHaveFocus();
    // Reachable from code, not with Tab.
    await expect.element(heading).toHaveAttribute("tabindex", "-1");
  });

  it("focuses the main while the screen has no heading", async () => {
    const screen = await renderApp();

    await screen.getByRole("link", { name: "Charge" }).click();

    await expect.element(screen.getByRole("main")).toHaveFocus();
  });
});
