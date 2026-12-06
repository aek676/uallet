import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { ChargeChecking } from "#/features/charge/components/charge-checking";
import { m } from "#/paraglide/messages.js";

describe("ChargeChecking", () => {
  it("shows that the payment is being checked", async () => {
    const screen = await render(
      <ChargeChecking error={false} onRetry={vi.fn<() => void>()} />,
    );

    await expect
      .element(screen.getByText(m.merchant_charge_qr_checking()))
      .toBeVisible();
  });

  it("offers a retry when listening failed", async () => {
    const onRetry = vi.fn<() => void>();
    const screen = await render(<ChargeChecking error onRetry={onRetry} />);

    await expect
      .element(screen.getByText(m.merchant_charge_qr_listen_error()))
      .toBeVisible();
    await screen.getByRole("button", { name: m.retry() }).click();

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
