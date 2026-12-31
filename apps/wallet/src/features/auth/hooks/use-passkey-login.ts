import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { loginChallenge } from "@repo/accounts/passkey-challenge";

import { createLoginChallenge } from "#/features/auth/api/create-login-challenge";
import { type LoginBody, logIn } from "#/features/auth/api/log-in";
import {
  keepsSignedBody,
  needsNewNonce,
} from "#/features/auth/utils/login-errors";
import { signWithAnyPasskey, supportsPasskeys } from "#/lib/passkey";
import { STUDENT_SESSION_KEY } from "#/lib/query-client";
import { toBase64Url } from "#/utils/base64-url";
import { encodeAssertion } from "#/utils/encode-assertion";

/** Within the 5 minutes a nonce lasts. */
export const NONCE_REFRESH_MS = 3 * 60_000;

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

/**
 * The login with the passkey. The nonce is asked as soon as the screen shows
 * and kept fresh, so that nothing is fetched between a tap and the passkey's
 * prompt (Safari may refuse it then).
 */
export function usePasskeyLogin() {
  const queryClient = useQueryClient();
  const supported = supportsPasskeys();
  /** Changes when the nonce can't be signed again. */
  const [attempt, setAttempt] = useState(0);
  /** Signed and maybe not received: sent again as it is. In memory only. */
  const [body, setBody] = useState<LoginBody | null>(null);
  const busy = useRef(false);

  const challenge = useQuery({
    queryKey: ["student-login", "challenge", attempt],
    queryFn: createLoginChallenge,
    // Once signed, the body is all that's sent.
    enabled: supported && body === null,
    gcTime: 0,
    networkMode: "always",
    refetchInterval: NONCE_REFRESH_MS,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });

  const login = useMutation({
    // Offline fails, instead of sending later behind the student's back.
    networkMode: "always",
    mutationFn: async (signed: Promise<LoginBody>) => {
      try {
        const request = await signed;
        setBody(request);
        const student = await logIn(request);
        // A check still on its way went without the cookie: its answer would
        // log the student out.
        await queryClient.cancelQueries({ queryKey: STUDENT_SESSION_KEY });
        queryClient.setQueryData(STUDENT_SESSION_KEY, student);
      } catch (error) {
        if (!keepsSignedBody(error)) setBody(null);
        if (needsNewNonce(error)) setAttempt((current) => current + 1);
        throw error;
      } finally {
        busy.current = false;
      }
    },
  });

  /** One at a time: a second tap can land before the button is disabled. */
  function send(signed: () => Promise<LoginBody>) {
    if (busy.current) return;
    busy.current = true;
    login.mutate(signed());
  }

  return {
    supported,
    challenge,
    error: login.error,
    pending: login.isPending,
    /** There's a signed answer to send again, with no prompt. */
    signed: body !== null,
    /** Call it from the click: the prompt opens straight away. */
    signIn: (nonce: string) => send(() => signBody(nonce)),
    resend: () => {
      if (body) send(() => Promise.resolve(body));
    },
  };
}
