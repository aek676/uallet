import { unwrap } from "@repo/api-client/errors";

import { anonymousApiClient } from "#/lib/api-client";

/** Ends the session and clears its cookie. */
export const logOut = () =>
  anonymousApiClient().accounts.session.delete().then(unwrap);
