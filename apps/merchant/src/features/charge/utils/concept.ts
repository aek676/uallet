import { z } from "zod";

import { MAX_CONCEPT_LENGTH } from "@repo/payments/charge";

import { m } from "#/paraglide/messages.js";

export const conceptSchema = z
  .string()
  .trim()
  .max(MAX_CONCEPT_LENGTH, {
    error: () => m.merchant_concept_too_long({ max: MAX_CONCEPT_LENGTH }),
  });
