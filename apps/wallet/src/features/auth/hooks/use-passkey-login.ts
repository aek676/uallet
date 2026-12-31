import { useQueryClient } from "@tanstack/react-query";

import { loginChallenge } from "@repo/accounts/passkey-challenge";

import { type LoginBody, logIn } from "#/features/auth/api/log-in";
import { usePasskeyRequest } from "#/hooks/use-passkey-request";
import { signWithAnyPasskey } from "#/lib/passkey";
import { STUDENT_SESSION_KEY } from "#/lib/query-client";
import { toBase64Url } from "#/utils/base64-url";
import { encodeAssertion } from "#/utils/encode-assertion";

/** The passkey's answer to `nonce`, as the API takes it. */
async function signBody(nonce: string): Promise<LoginBody> {
  const { credentialId, assertion } = await signWithAnyPasskey(
    loginChallenge(nonce),
  );
  return {
    credentialId: toBase64Url(credentialId),
    nonce,
    assertion: encodeAssertion(assertion),
  };
}

/** The login with the passkey. */
export function usePasskeyLogin() {
  const queryClient = useQueryClient();

  return usePasskeyRequest({
    name: "student-login",
    sign: signBody,
    send: async (body) => {
      const student = await logIn(body);
      // A check still on its way went without the cookie: its answer would log
      // the student out.
      await queryClient.cancelQueries({ queryKey: STUDENT_SESSION_KEY });
      queryClient.setQueryData(STUDENT_SESSION_KEY, student);
    },
  });
}
