import { address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import {
  encodeChargeLink,
  encodeTransactionRequest,
  type TransferRequest,
} from "@repo/payments/solana-pay";

import { ENV } from "#/config/env";
import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import {
  checkPaymentLink,
  createPaymentLinkSchema,
  toPaymentLink,
} from "#/features/pay/utils/payment-link";

const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = createReference();

const schema = createPaymentLinkSchema(PAYER);

const request: TransferRequest = {
  recipient: MERCHANT,
  amount: 1_200_000n,
  splToken: PAYMENT_TOKEN.mint,
  reference: [createReference()],
  label: "Cafetería Central",
  message: "Café con leche",
};

const longLink: PaymentLink = { kind: "transaction-request", request };
const shortLink: PaymentLink = { kind: "charge-link", reference: REFERENCE };

function link(
  overrides: Partial<TransferRequest> = {},
  endpoint = ENV.paymentRequestUrl,
): string {
  return encodeTransactionRequest(
    endpoint,
    { ...request, ...overrides },
    PAYMENT_TOKEN.decimals,
  );
}

function shortLinkAt(reference: string, query = ""): string {
  return `solana:${encodeURIComponent(
    `${ENV.paymentRequestUrl}/${reference}${query}`,
  )}`;
}

function messagesOf(input: string): string[] | undefined {
  return schema.safeParse(input).error?.issues.map((issue) => issue.message);
}

describe("createPaymentLinkSchema", () => {
  it("transforms a long link into its transfer request", () => {
    expect(schema.parse(link())).toEqual(longLink);
  });

  it("transforms a short link into its charge reference", () => {
    expect(
      schema.parse(encodeChargeLink(ENV.paymentRequestUrl, REFERENCE)),
    ).toEqual(shortLink);
  });

  it("ignores spaces around the link", () => {
    expect(schema.parse(`  ${link()}\n`)).toEqual(longLink);
  });

  it.each(["", "   "])("asks for the link when it is %j", (input) => {
    expect(messagesOf(input)).toEqual(["Paste the payment link."]);
  });

  it.each([
    ["text", "hola"],
    ["another protocol", "https://example.com"],
    [
      "a transfer request",
      `solana:${MERCHANT}?amount=1&spl-token=${PAYMENT_TOKEN.mint}`,
    ],
    [
      "a transaction request to another server",
      link({}, "https://example.com/pay"),
    ],
    [
      "a charge without amount",
      link().replace(encodeURIComponent("amount=1.2&"), ""),
    ],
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

  it("rejects another token", () => {
    expect(messagesOf(link({ splToken: createReference() }))).toEqual([
      `This charge isn't in ${PAYMENT_TOKEN.symbol}.`,
    ]);
  });

  it("rejects a request without reference", () => {
    expect(messagesOf(link({ reference: [] }))).toEqual([
      "This charge has no reference: the merchant couldn't confirm it.",
    ]);
  });

  it("rejects paying yourself", () => {
    expect(messagesOf(link({ recipient: PAYER }))).toEqual([
      "You can't pay yourself.",
    ]);
  });
});

describe("checkPaymentLink", () => {
  it("returns the link of a valid long link", () => {
    expect(checkPaymentLink(link(), PAYER)).toEqual({
      success: true,
      link: longLink,
    });
  });

  it("returns the link of a valid short link", () => {
    expect(
      checkPaymentLink(
        encodeChargeLink(ENV.paymentRequestUrl, REFERENCE),
        PAYER,
      ),
    ).toEqual({ success: true, link: shortLink });
  });

  it.each(["", "   "])("calls a %j link invalid", (input) => {
    expect(checkPaymentLink(input, PAYER)).toEqual({
      success: false,
      message: "This link isn't a valid charge.",
    });
  });

  it("says why the wallet can't pay it", () => {
    expect(checkPaymentLink(link({ recipient: PAYER }), PAYER)).toEqual({
      success: false,
      message: "You can't pay yourself.",
    });
  });
});

describe("toPaymentLink", () => {
  it("encodes a long link as a transaction request to the API", () => {
    expect(toPaymentLink(longLink)).toBe(link());
  });

  it("encodes a short link as the charge's URL", () => {
    expect(toPaymentLink(shortLink)).toBe(
      encodeChargeLink(ENV.paymentRequestUrl, REFERENCE),
    );
  });

  it("round-trips the long link through createPaymentLinkSchema", () => {
    const tricky: TransferRequest = {
      ...request,
      reference: [createReference(), createReference()],
      label: "Café & Té? #1",
      message: "Menú del día: 1/2 + bebida, 100% = ok",
    };
    expect(
      schema.parse(
        toPaymentLink({ kind: "transaction-request", request: tricky }),
      ),
    ).toEqual({
      kind: "transaction-request",
      request: tricky,
    });
  });

  it("round-trips the short link through createPaymentLinkSchema", () => {
    expect(schema.parse(toPaymentLink(shortLink))).toEqual(shortLink);
  });
});
