import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { createPasskeyChallenge } from "#/lib/create-passkey-challenge";
import { supportsPasskeys } from "#/lib/passkey";
import { keepsSignedBody, needsNewNonce } from "#/utils/passkey-request-errors";

/** Within the 5 minutes a nonce lasts. */
export const NONCE_REFRESH_MS = 3 * 60_000;

type PasskeyRequest<Body> = {
  /** Names the request's nonce in the cache. */
  name: string;
  /** Whether there's something to sign now: no nonce is asked otherwise. */
  enabled?: boolean;
  /** Has the passkey sign `nonce`: what the API takes. */
  sign: (nonce: string) => Promise<Body>;
  /** Sends it, and does what follows the answer. */
  send: (body: Body) => Promise<void>;
};

/**
 * A request the passkey signs a nonce of the API for. The nonce is asked as soon
 * as the screen shows and kept fresh, so that nothing is fetched between a tap
 * and the passkey's prompt (Safari may refuse it then).
 */
export function usePasskeyRequest<Body>({
  name,
  enabled = true,
  sign,
  send,
}: PasskeyRequest<Body>) {
  const supported = supportsPasskeys();
  /** Changes when the nonce can't be signed again. */
  const [attempt, setAttempt] = useState(0);
  /** Signed and maybe not received: sent again as it is. In memory only. */
  const [body, setBody] = useState<Body | null>(null);
  const busy = useRef(false);

  const challenge = useQuery({
    queryKey: [name, "challenge", attempt],
    queryFn: createPasskeyChallenge,
    // Once signed, the body is all that's sent.
    enabled: supported && enabled && body === null,
    // Enabled again after a while, it asks for a fresh one.
    staleTime: NONCE_REFRESH_MS,
    gcTime: 0,
    networkMode: "always",
    refetchInterval: NONCE_REFRESH_MS,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });

  const request = useMutation({
    // Offline fails, instead of sending later behind the student's back.
    networkMode: "always",
    mutationFn: async (signed: Promise<Body>) => {
      try {
        const signedBody = await signed;
        setBody(signedBody);
        await send(signedBody);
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
  function mutate(signed: () => Promise<Body>) {
    if (busy.current) return;
    busy.current = true;
    request.mutate(signed());
  }

  return {
    supported,
    challenge,
    error: request.error,
    pending: request.isPending,
    /** There's a signed answer to send again, with no prompt. */
    signed: body !== null,
    /** Call it from the click: the prompt opens straight away. */
    signIn: (nonce: string) => mutate(() => sign(nonce)),
    resend: () => {
      if (body !== null) mutate(() => Promise.resolve(body));
    },
  };
}
