import type { Address } from "@solana/kit";
import { z } from "zod";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import {
  encodeChargeLink,
  encodeTransactionRequest,
  findTransferRequestProblem,
  parseChargeLink,
  parseTransactionRequest,
  TransferRequestError,
} from "@repo/payments/solana-pay";

import { ENV } from "#/config/env";
import {
  chargeProblemMessage,
  type PaymentLink,
} from "#/features/pay/utils/payable-charge";
import { m } from "#/paraglide/messages.js";

/**
 * The `solana:` link of a charge, to hand it to another screen in the URL.
 * Rebuilt from what the wallet read, it only carries what Uallet pays.
 */
export function toPaymentLink(link: PaymentLink): string {
  return link.kind === "charge-link"
    ? encodeChargeLink(ENV.paymentRequestUrl, link.reference)
    : encodeTransactionRequest(
        ENV.paymentRequestUrl,
        link.request,
        PAYMENT_TOKEN.decimals,
      );
}

function parseLink(value: string): PaymentLink | null {
  try {
    return {
      kind: "transaction-request",
      request: parseTransactionRequest(
        value,
        ENV.paymentRequestUrl,
        PAYMENT_TOKEN.decimals,
      ),
    };
  } catch (error) {
    if (!(error instanceof TransferRequestError)) throw error;
  }

  // The two forms are disjoint: a short link has no charge in its query.
  try {
    return {
      kind: "charge-link",
      reference: parseChargeLink(value, ENV.paymentRequestUrl),
    };
  } catch (error) {
    if (error instanceof TransferRequestError) return null;
    throw error;
  }
}

/** Why the wallet can't pay this link, or `null` if it can. */
function rejectionOf(link: PaymentLink, payer: Address): string | null {
  // A short link has no charge to check until the API answers.
  if (link.kind !== "transaction-request") return null;
  const problem = findTransferRequestProblem(link.request, {
    payer,
    token: PAYMENT_TOKEN,
  });
  return problem === null ? null : chargeProblemMessage(problem);
}

/**
 * Validates a scanned or pasted `solana:` link and transforms it into the
 * charge `payer` can pay. Only links to our API's payment endpoint are
 * charges: a long transaction request, or a stored charge's short link. Links
 * come from outside the app: the long form only says the charge is payable,
 * not that the merchant is who it claims; the short one is checked by the API.
 */
export function createPaymentLinkSchema(payer: Address) {
  return z
    .string()
    .trim()
    .min(1, { error: () => m.wallet_link_required(), abort: true })
    .transform((value, ctx) => {
      const link = parseLink(value);
      const message = link ? rejectionOf(link, payer) : m.wallet_link_invalid();
      if (!link || message) {
        ctx.issues.push({
          code: "custom",
          message: message ?? "",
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
export function checkPaymentLink(
  link: string,
  payer: Address,
): PaymentLinkCheck {
  if (link.trim() === "")
    return { success: false, message: m.wallet_link_invalid() };
  const result = createPaymentLinkSchema(payer).safeParse(link);
  return result.success
    ? { success: true, link: result.data }
    : {
        success: false,
        message: result.error.issues[0]?.message ?? m.wallet_link_invalid(),
      };
}
