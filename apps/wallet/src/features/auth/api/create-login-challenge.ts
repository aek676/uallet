import { unwrap } from "@repo/api-client/errors";

import { anonymousApiClient } from "#/lib/api-client";

/** A nonce for the passkey to sign, usable once. */
export const createLoginChallenge = ({ signal }: { signal?: AbortSignal }) =>
  anonymousApiClient()
    .accounts.challenges.post(undefined, { fetch: { signal } })
    .then(unwrap);
