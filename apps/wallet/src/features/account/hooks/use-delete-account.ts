import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";

import { deleteAccountChallenge } from "@repo/accounts/passkey-challenge";
import { isApiError } from "@repo/api-client/errors";

import {
  deleteAccount,
  type DeletionBody,
} from "#/features/account/api/delete-account";
import { usePasskeyRequest } from "#/hooks/use-passkey-request";
import { signWithAnyPasskey } from "#/lib/passkey";
import { clearAccountCache, STUDENT_SESSION_KEY } from "#/lib/query-client";
import { m } from "#/paraglide/messages.js";
import { encodeAssertion } from "#/utils/encode-assertion";

/** The passkey's answer to `nonce`, as the API takes it. */
async function signBody(nonce: string): Promise<DeletionBody> {
  const { assertion } = await signWithAnyPasskey(deleteAccountChallenge(nonce));
  return { nonce, assertion: encodeAssertion(assertion) };
}

type DeleteAccountOptions = {
  /** Whether the account can be deleted now. */
  enabled: boolean;
  /** The API found money in the wallet. */
  onBalanceNotZero: () => void;
};

/** Deleting the account: the passkey's prompt is the confirmation. */
export function useDeleteAccount({
  enabled,
  onBalanceNotZero,
}: DeleteAccountOptions) {
  const queryClient = useQueryClient();
  const router = useRouter();

  /** Logs out, without asking the API: there's no session any more. */
  async function forgetSession() {
    // A check still on its way would bring the student back.
    await queryClient.cancelQueries({ queryKey: STUDENT_SESSION_KEY });
    queryClient.setQueryData(STUDENT_SESSION_KEY, null);
  }

  return usePasskeyRequest({
    name: "account-deletion",
    enabled,
    sign: signBody,
    send: async (body) => {
      try {
        await deleteAccount(body);
      } catch (error) {
        if (isApiError(error) && error.status === 401) {
          // It ended, or a lost answer had deleted the account: we can't tell.
          await forgetSession();
          toast.info(m.wallet_session_ended());
        } else if (isApiError(error) && error.code === "balance_not_zero") {
          onBalanceNotZero();
        }
        throw error;
      }
      await forgetSession();
      clearAccountCache(queryClient);
      toast.success(m.wallet_delete_done());
      // The screen still blocks leaving while this request is on its way.
      await router.navigate({ to: "/", replace: true, ignoreBlocker: true });
    },
  });
}
