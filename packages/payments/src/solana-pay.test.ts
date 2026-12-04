import { type Address, address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "./config";
import { createReference } from "./reference";
import {
  encodeChargeLink,
  findTransferRequestProblem,
  parseChargeLink,
  type TransferRequest,
  TransferRequestError,
  type TransferRequestProblem,
} from "./solana-pay";

const ENDPOINT = "https://api.example.com/pay";
const RECIPIENT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const REFERENCE = address("11111111111111111111111111111111");
const MINT = PAYMENT_TOKEN.mint;

const request: TransferRequest = {
  recipient: RECIPIENT,
  amount: 1_200_000n,
  splToken: MINT,
  reference: [REFERENCE],
  label: "Cafetería Central",
  message: "Café con leche",
};

/** A `solana:` link to `url`, encoded as the spec requires. */
function linkTo(url: string): string {
  return `solana:${encodeURIComponent(url)}`;
}

describe("encodeChargeLink", () => {
  it("builds a link to the endpoint with only the reference", () => {
    const reference = createReference();
    const link = encodeChargeLink(ENDPOINT, reference);
    expect(link).toBe(linkTo(`${ENDPOINT}/${reference}`));
    expect(link).toMatch(/^solana:https%3A%2F%2Fapi\.example\.com%2Fpay%2F/);
    expect(link).not.toMatch(/[?&=]/);
  });

  it("round-trips a random reference", () => {
    const reference = createReference();
    expect(
      parseChargeLink(encodeChargeLink(ENDPOINT, reference), ENDPOINT),
    ).toBe(reference);
  });

  it("rejects a reference that isn't an address", () => {
    // The encoder's type forbids this: the test checks the runtime guard.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a bad value the Address type rules out
    const notAnAddress = "abc" as Address;
    expect(() => encodeChargeLink(ENDPOINT, notAnAddress)).toThrow(
      TransferRequestError,
    );
  });

  it.each([`${ENDPOINT}?a=1`, `${ENDPOINT}#a`])(
    "rejects an endpoint with a query or a hash (%s)",
    (endpoint) => {
      expect(() => encodeChargeLink(endpoint, createReference())).toThrow(
        TypeError,
      );
    },
  );
});

describe("parseChargeLink", () => {
  const reference = createReference();

  it("reads the reference of a charge link", () => {
    expect(parseChargeLink(linkTo(`${ENDPOINT}/${reference}`), ENDPOINT)).toBe(
      reference,
    );
  });

  it("accepts an unencoded link", () => {
    expect(parseChargeLink(`solana:${ENDPOINT}/${reference}`, ENDPOINT)).toBe(
      reference,
    );
  });

  it("compares the endpoint as a URL, e.g. with its default port written out", () => {
    expect(
      parseChargeLink(
        linkTo(`https://api.example.com:443/pay/${reference}`),
        ENDPOINT,
      ),
    ).toBe(reference);
  });

  it.each([
    ["not a URL", "1.2 EURC"],
    ["another protocol", `https://example.com/${reference}`],
    [
      "a transfer request",
      `solana:${RECIPIENT}?amount=1&spl-token=${MINT}&reference=${REFERENCE}`,
    ],
    [
      "a long link",
      linkTo(
        `${ENDPOINT}?recipient=${RECIPIENT}&amount=1.2&spl-token=${MINT}` +
          `&reference=${REFERENCE}&label=Cafeter%C3%ADa%20Central`,
      ),
    ],
    ["another host", linkTo(`https://evil.example.com/pay/${reference}`)],
    ["another path", linkTo(`https://api.example.com/other/${reference}`)],
    [
      "a path without a slash",
      linkTo(`https://api.example.com/pay${reference}`),
    ],
    ["a request over HTTP", linkTo(`http://api.example.com/pay/${reference}`)],
    ["an empty reference", linkTo(`${ENDPOINT}/`)],
    ["two segments", linkTo(`${ENDPOINT}/${reference}/${REFERENCE}`)],
    ["a query", linkTo(`${ENDPOINT}/${reference}?a=1`)],
    ["a hash", linkTo(`${ENDPOINT}/${reference}#a`)],
    ["a reference that isn't an address", linkTo(`${ENDPOINT}/abc`)],
    [
      "a badly encoded link",
      "solana:https%3A%2F%2Fapi.example.com%2Fpay%2F%E0%A4%A",
    ],
  ])("rejects %s", (_, link) => {
    expect(() => parseChargeLink(link, ENDPOINT)).toThrow(TransferRequestError);
  });
});

describe("findTransferRequestProblem", () => {
  const check = (overrides: Partial<TransferRequest>) =>
    findTransferRequestProblem(
      { ...request, ...overrides },
      { payer: PAYER, token: PAYMENT_TOKEN },
    );

  it("finds nothing wrong with a payable charge", () => {
    expect(check({})).toBeNull();
  });

  it.each<[TransferRequestProblem, Partial<TransferRequest>]>([
    ["wrong-token", { splToken: createReference() }],
    ["no-reference", { reference: [] }],
    ["self-payment", { recipient: PAYER }],
  ])("finds %s", (problem, overrides) => {
    expect(check(overrides)).toBe(problem);
  });
});
