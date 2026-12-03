import { z } from "zod";

import { toBaseUnits } from "@repo/payments/amount";
import {
  type ChargeAmountProblem,
  findChargeAmountProblem,
  MAX_CHARGE_UNITS,
} from "@repo/payments/charge";
import { PAYMENT_TOKEN } from "@repo/payments/config";

import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

// Digits with an optional comma or dot and up to 2 decimals (cents), in any
// language. At least one digit before the separator. No thousands
// separators: "1.000" or "1,000" would be ambiguous.
const EURO_AMOUNT = /^\d+(?:[.,]\d{1,2})?$/;
const HAS_MORE_DECIMALS = /^\d+[.,]\d{3,}$/;

const AMOUNT_PROBLEMS: Record<ChargeAmountProblem, () => string> = {
  "not-positive": () => m.merchant_amount_not_positive(),
  "too-many-decimals": () => m.merchant_amount_too_many_decimals(),
  "too-large": () =>
    m.merchant_amount_too_large({
      max: formatEuros(MAX_CHARGE_UNITS, PAYMENT_TOKEN.decimals),
    }),
};

/**
 * Validates what the shop assistant types ("1,20", "1.20", "1") and
 * transforms it into base units of the payment token (`1_200_000n` with 6
 * decimals).
 *
 * Messages are functions: built when validating, in the current language.
 */
export const euroAmountSchema = z
  .string()
  .trim()
  .min(1, { error: () => m.merchant_amount_required(), abort: true })
  .refine((value) => !HAS_MORE_DECIMALS.test(value), {
    error: () => m.merchant_amount_too_many_decimals(),
    abort: true,
  })
  .regex(EURO_AMOUNT, { error: () => m.merchant_amount_invalid() })
  .transform((value) =>
    toBaseUnits(value.replace(",", "."), PAYMENT_TOKEN.decimals),
  )
  .superRefine((units, ctx) => {
    const problem = findChargeAmountProblem(units);
    if (problem !== null) {
      ctx.addIssue({ code: "custom", message: AMOUNT_PROBLEMS[problem]() });
    }
  });
