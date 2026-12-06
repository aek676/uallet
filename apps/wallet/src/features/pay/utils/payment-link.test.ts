import { address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { encodeChargeLink } from "@repo/payments/solana-pay";

import { ENV } from "#/config/env";
import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import {
  checkPaymentLink,
  createPaymentLinkSchema,
  toPaymentLink,
} from "#/features/pay/utils/payment-link";

const RECIPIENT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = createReference();

const schema = createPaymentLinkSchema();

const shortLink: PaymentLink = { reference: REFERENCE };

/** The form a past merchant app put in its QR, before stored charges. */
const longLink = `solana:${encodeURIComponent(
  `${ENV.paymentRequestUrl}?recipient=${RECIPIENT}&amount=1.2` +
    `&spl-token=${PAYMENT_TOKEN.mint}&reference=${REFERENCE}` +
    "&label=Cafeter%C3%ADa%20Central",
)}`;

function shortLinkAt(reference: string, query = ""): string {
  return `solana:${encodeURIComponent(
    `${ENV.paymentRequestUrl}/${reference}${query}`,
  )}`;
}

function messagesOf(input: string): string[] | undefined {
  return schema.safeParse(input).error?.issues.map((issue) => issue.message);
}

describe("createPaymentLinkSchema", () => {
  it("transforms a short link into its charge reference", () => {
    expect(
      schema.parse(encodeChargeLink(ENV.paymentRequestUrl, REFERENCE)),
    ).toEqual(shortLink);
  });

  it("ignores spaces around the link", () => {
    expect(
      schema.parse(`  ${encodeChargeLink(ENV.paymentRequestUrl, REFERENCE)}\n`),
    ).toEqual(shortLink);
  });

  it.each(["", "   "])("asks for the link when it is %j", (input) => {
    expect(messagesOf(input)).toEqual(["Paste the payment link."]);
  });

  it.each([
    ["text", "hola"],
    ["another protocol", "https://example.com"],
    [
      "a transfer request",
      `solana:${RECIPIENT}?amount=1&spl-token=${PAYMENT_TOKEN.mint}`,
    ],
    ["a long link, which is no longer accepted", longLink],
    [
      "a short link to another server",
      encodeChargeLink("https://example.com/pay", REFERENCE),
    ],
    ["a short link with a query", shortLinkAt(REFERENCE, "?amount=1.2")],
    ["a short link with two segments", shortLinkAt(`${REFERENCE}/extra`)],
    ["a short link with a reference that isn't an address", shortLinkAt("1")],
  ])("rejects %s", (_, input) => {
    expect(messagesOf(input)).toEqual(["This link isn't a valid charge."]);
  });
});

describe("checkPaymentLink", () => {
  it("returns the link of a valid short link", () => {
    expect(
      checkPaymentLink(encodeChargeLink(ENV.paymentRequestUrl, REFERENCE)),
    ).toEqual({ success: true, link: shortLink });
  });

  it.each(["", "   "])("calls a %j link invalid", (input) => {
    expect(checkPaymentLink(input)).toEqual({
      success: false,
      message: "This link isn't a valid charge.",
    });
  });

  it("calls a long link invalid", () => {
    expect(checkPaymentLink(longLink)).toEqual({
      success: false,
      message: "This link isn't a valid charge.",
    });
  });
});

describe("toPaymentLink", () => {
  it("encodes a short link as the charge's URL", () => {
    expect(toPaymentLink(shortLink)).toBe(
      encodeChargeLink(ENV.paymentRequestUrl, REFERENCE),
    );
  });

  it("round-trips the short link through createPaymentLinkSchema", () => {
    expect(schema.parse(toPaymentLink(shortLink))).toEqual(shortLink);
  });
});
