import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";

import { ENV } from "#/config/env";
import { SignUp } from "#/features/sign-up/components/sign-up";
import { STUDENT_SESSION_KEY } from "#/lib/query-client";

/** Outside the login gate: a student without a wallet has nothing to log in. */
export const Route = createFileRoute("/sign-up")({
  beforeLoad: () => {
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router's way to show the not-found screen: `notFound()` isn't an `Error`
    if (!ENV.passkeyWallet) throw notFound();
  },
  component: SignUpRoute,
});

function SignUpRoute() {
  const queryClient = useQueryClient();

  return (
    <SignUp
      // The gate may have seen that there's no session: it asks again.
      onCreated={() =>
        queryClient.removeQueries({ queryKey: STUDENT_SESSION_KEY })
      }
    />
  );
}
