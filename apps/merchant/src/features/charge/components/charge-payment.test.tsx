import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { ChargePayment } from "#/features/charge/components/charge-payment";
import {
  type ChargePaymentState,
  useChargePayment,
} from "#/features/charge/hooks/use-charge-payment";
import { createCharge } from "#/features/charge/testing/charge-fixtures";
import { m } from "#/paraglide/messages.js";

// The watcher is tested on its own: here the screen only reacts to its state.
vi.mock(import("#/features/charge/hooks/use-charge-payment"), () => ({
  useChargePayment: vi.fn<typeof useChargePayment>(),
}));

const MINUTE_MS = 60_000;

beforeEach(() => {
  vi.mocked(useChargePayment).mockReset();
});

/** `DeadEndCard` links to the new charge form, so the screen needs a router. */
function renderInRouter(ui: ReactNode) {
  const root = createRootRoute({ component: () => ui });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

function renderChargePayment({
  state,
  expired,
}: {
  state: ChargePaymentState;
  expired: boolean;
}) {
  vi.mocked(useChargePayment).mockReturnValue({
    state,
    retry: vi.fn<ReturnType<typeof useChargePayment>["retry"]>(),
  });
  const expiresAt = new Date(Date.now() + (expired ? -1 : 1) * MINUTE_MS);
  return renderInRouter(
    <ChargePayment
      charge={createCharge({ expiresAt })}
      knownPaid={false}
      onClose={vi.fn<() => void>()}
      onCancel={vi.fn<() => Promise<void>>()}
    />,
  );
}

describe("ChargePayment", () => {
  it("shows a payment being checked instead of an expired charge", async () => {
    const screen = await renderChargePayment({
      state: { status: "checking" },
      expired: true,
    });

    await expect
      .element(screen.getByText(m.merchant_charge_qr_checking()))
      .toBeVisible();
    await expect
      .element(screen.getByText(m.merchant_charge_expired_title()))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("img", { name: m.merchant_charge_qr_title() }))
      .not.toBeInTheDocument();
  });

  it("shows an expired charge once nothing is being checked", async () => {
    const screen = await renderChargePayment({
      state: { status: "waiting" },
      expired: true,
    });

    await expect
      .element(screen.getByText(m.merchant_charge_expired_title()))
      .toBeVisible();
    await expect
      .element(screen.getByText(m.merchant_charge_qr_checking()))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("img", { name: m.merchant_charge_qr_title() }))
      .not.toBeInTheDocument();
  });
});
