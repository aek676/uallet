import { isApiError } from "@repo/api-client/errors";

/**
 * Whether the same signed body can be sent again: no answer, or one that
 * doesn't use up the nonce.
 */
export function keepsSignedBody(error: unknown): boolean {
  return (
    isApiError(error) &&
    (error.status === undefined || error.status === 429 || error.status >= 500)
  );
}

/** Whether the nonce can't be signed again. */
export function needsNewNonce(error: unknown): boolean {
  // The challenge's builder refused it.
  if (error instanceof RangeError) return true;
  return (
    isApiError(error) &&
    (error.code === "challenge_expired" ||
      error.code === "invalid_body" ||
      error.code === "invalid_signature")
  );
}
