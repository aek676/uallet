import { z } from "zod";

import { m } from "#/paraglide/messages.js";

/**
 * Any email: unlike the wallet's login, a merchant needn't use a university
 * one. What makes an account a merchant is its attestation in the registry.
 */
export const emailSchema = z
  .string()
  .trim()
  .pipe(
    z.email({
      error: (issue) =>
        issue.input === ""
          ? m.merchant_email_required()
          : m.merchant_email_invalid(),
    }),
  );
