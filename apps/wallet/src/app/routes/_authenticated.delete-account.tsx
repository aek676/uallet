import { createFileRoute, notFound } from "@tanstack/react-router";

import { ENV } from "#/config/env";
import { DeleteAccountScreen } from "#/features/account/components/delete-account-screen";
import { usePaymentTokenBalance } from "#/features/balance/hooks/use-payment-token-balance";
import { useConnectedAccount } from "#/hooks/use-connected-account";

/** Only the passkey wallet has an account of ours to delete. */
export const Route = createFileRoute("/_authenticated/delete-account")({
  beforeLoad: () => {
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router's way to show the not-found screen: `notFound()` isn't an `Error`
    if (!ENV.passkeyWallet) throw notFound();
  },
  component: DeleteAccount,
});

function DeleteAccount() {
  const { address } = useConnectedAccount();
  const { amount, error, refreshing, refresh } =
    usePaymentTokenBalance(address);

  return (
    <DeleteAccountScreen
      balance={{ amount, failed: error !== undefined, refreshing, refresh }}
    />
  );
}
