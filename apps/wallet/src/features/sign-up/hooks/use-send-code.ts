import { useRequestEmailCode } from "#/features/sign-up/api/request-email-code";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";

/** Sends the code and moves the sign-up on to typing it. */
export function useSendCode(dispatch: Dispatch) {
  return useRequestEmailCode({
    onSuccess: (_, { email }) =>
      dispatch({ type: "code-sent", email, at: Date.now() }),
  });
}
