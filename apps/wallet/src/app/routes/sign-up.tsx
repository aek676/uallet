import { createFileRoute, notFound } from "@tanstack/react-router";

import { ENV } from "#/config/env";
import { SignUp } from "#/features/sign-up/components/sign-up";

/** Outside the login gate: a student without a wallet has nothing to log in. */
export const Route = createFileRoute("/sign-up")({
  beforeLoad: () => {
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router's way to show the not-found screen: `notFound()` isn't an `Error`
    if (!ENV.passkeyWallet) throw notFound();
  },
  component: SignUp,
});
