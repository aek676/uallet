import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { isApiError } from "@repo/api-client/errors";

import { getWalletPreparationQueryOptions } from "#/features/sign-up/api/get-wallet-preparation";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";
import type { WalletScreen } from "#/features/sign-up/utils/sign-up-state";

/**
 * What the passkey signs, asked as soon as the code is right (an email with a
 * wallet gets no passkey) and kept fresh in the background, so that nothing is
 * fetched between a tap and the passkey's prompt.
 */
export function useWalletPreparation(
  { proof, body }: WalletScreen,
  attempt: number,
  dispatch: Dispatch,
) {
  const query = useQuery({
    ...getWalletPreparationQueryOptions(proof, attempt),
    // Once signed, the body is all that's sent.
    enabled: body === null,
  });

  const { error } = query;
  useEffect(() => {
    if (!isApiError(error)) return;
    if (error.status === 401) {
      dispatch({ type: "preparation-refused", reason: "proof-expired" });
    } else if (error.code === "wallet_exists") {
      dispatch({ type: "preparation-refused", reason: "wallet-exists" });
    }
  }, [error, dispatch]);

  return query;
}

export type WalletPreparation = ReturnType<typeof useWalletPreparation>;
