import { z } from "zod";

import { unwrap } from "@repo/api-client/errors";
import { addressSchema } from "@repo/payments/schemas";

import { anonymousApiClient } from "#/lib/api-client";

/** The student of a session, as the API answers it. */
export const studentSchema = z.object({
  address: addressSchema,
  email: z.string(),
});

export type Student = z.infer<typeof studentSchema>;

/** Who the session cookie is, or 401. It also keeps the session going. */
export const getStudentSession = ({ signal }: { signal?: AbortSignal }) =>
  anonymousApiClient()
    .accounts.session.get({ fetch: { signal } })
    .then(unwrap)
    .then((data) => studentSchema.parse(data));
