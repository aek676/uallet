import type { ApiClient } from "@repo/api-client/client";
import { unwrap } from "@repo/api-client/errors";

import { studentSchema } from "#/features/auth/api/get-student-session";
import { anonymousApiClient } from "#/lib/api-client";

/** The body of `POST /accounts/session`. */
export type LoginBody = Parameters<ApiClient["accounts"]["session"]["post"]>[0];

/** Opens the session, whose cookie the browser keeps. */
export const logIn = (body: LoginBody) =>
  anonymousApiClient()
    .accounts.session.post(body)
    .then(unwrap)
    .then((data) => studentSchema.parse(data));
