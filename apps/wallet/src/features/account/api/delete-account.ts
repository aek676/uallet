import type { ApiClient } from "@repo/api-client/client";
import { unwrap } from "@repo/api-client/errors";

import { anonymousApiClient } from "#/lib/api-client";

/** The body of `POST /accounts/deletion`. */
export type DeletionBody = Parameters<
  ApiClient["accounts"]["deletion"]["post"]
>[0];

/** Deletes the account of the session's cookie, and clears it. */
export const deleteAccount = (body: DeletionBody) =>
  anonymousApiClient().accounts.deletion.post(body).then(unwrap);
