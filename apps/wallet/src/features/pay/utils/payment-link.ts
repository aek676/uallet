import { z } from "zod";

import {
  encodeChargeLink,
  parseChargeLink,
  TransferRequestError,
} from "@repo/payments/solana-pay";

import { ENV } from "#/config/env";
import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import { m } from "#/paraglide/messages.js";

/**
 * The `solana:` link of a charge, to hand it to another screen in the URL.
 * Rebuilt from what the wallet read, it only carries what Uallet pays.
 */
export function toPaymentLink(link: PaymentLink): string {
  return encodeChargeLink(ENV.paymentRequestUrl, link.reference);
}

function parseLink(value: string): PaymentLink | null {
  try {
    return { reference: parseChargeLink(value, ENV.paymentRequestUrl) };
  } catch (error) {
    if (error instanceof TransferRequestError) return null;
    throw error;
  }
}

/**
 * Validates a scanned or pasted `solana:` link and transforms it into the
 * charge the wallet can pay. Only a link to our API's payment endpoint is a
 * charge: a short link that names a stored charge. Links come from outside
 * the app, and the API checks the charge: it isn't in the link.
 */
export function createPaymentLinkSchema() {
  return z
    .string()
    .trim()
    .min(1, { error: () => m.wallet_link_required(), abort: true })
    .transform((value, ctx) => {
      const link = parseLink(value);
      if (!link) {
        ctx.issues.push({
          code: "custom",
          message: m.wallet_link_invalid(),
          input: value,
        });
        return z.NEVER;
      }
      return link;
    });
}

export type PaymentLinkCheck =
  | { success: true; link: PaymentLink }
  | { success: false; message: string };

/**
 * Checks a link that came in the URL, like `createPaymentLinkSchema`. An
 * empty one is just an invalid link: nobody pasted it.
 */
export function checkPaymentLink(link: string): PaymentLinkCheck {
  if (link.trim() === "")
    return { success: false, message: m.wallet_link_invalid() };
  const result = createPaymentLinkSchema().safeParse(link);
  return result.success
    ? { success: true, link: result.data }
    : {
        success: false,
        message: result.error.issues[0]?.message ?? m.wallet_link_invalid(),
      };
}
