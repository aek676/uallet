import { useMutation } from "@tanstack/react-query";

import { unwrap } from "@repo/api-client/errors";
import type { Locale } from "@repo/i18n/locales";

import { anonymousApiClient } from "#/lib/api-client";
import type { MutationConfig } from "#/lib/query-client";

/** Emails a 6-digit code, in `locale`. */
export const requestEmailCode = ({
  email,
  locale,
}: {
  email: string;
  locale: Locale;
}) =>
  anonymousApiClient()
    .accounts["email-codes"].post({ email, locale })
    .then(unwrap);

export function useRequestEmailCode(
  mutationConfig?: MutationConfig<typeof requestEmailCode>,
) {
  return useMutation({
    // Offline fails, instead of sending later behind the student's back.
    networkMode: "always",
    ...mutationConfig,
    mutationFn: requestEmailCode,
  });
}
