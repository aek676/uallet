import { unwrap } from "@repo/api-client/errors";

import { anonymousApiClient } from "#/lib/api-client";

/**
 * A nonce for the passkey to sign, usable once: what it's for is in the text the
 * passkey signs.
 */
export const createPasskeyChallenge = ({ signal }: { signal?: AbortSignal }) =>
  anonymousApiClient()
    .accounts.challenges.post(undefined, { fetch: { signal } })
    .then(unwrap);
