import { useMutation } from "@tanstack/react-query";

import { unwrap } from "@repo/api-client/errors";

import { anonymousApiClient } from "#/lib/api-client";
import type { MutationConfig } from "#/lib/query-client";

/** The right code answers the email proof. */
export const checkEmailCode = ({
  email,
  code,
}: {
  email: string;
  code: string;
}) =>
  anonymousApiClient()
    .accounts["email-codes"].check.post({ email, code })
    .then(unwrap);

export function useCheckEmailCode(
  mutationConfig?: MutationConfig<typeof checkEmailCode>,
) {
  return useMutation({
    networkMode: "always",
    ...mutationConfig,
    mutationFn: checkEmailCode,
  });
}
