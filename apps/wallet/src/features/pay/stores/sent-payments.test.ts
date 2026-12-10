import { signature } from "@solana/kit";
import { afterEach, describe, expect, it } from "vitest";

import { createReference } from "@repo/payments/reference";

import {
  findSentPayment,
  recordHeightBound,
  recordSentPayment,
  parseSentPayment,
  paymentHistory,
  type SentPayment,
  sentPayments,
} from "#/features/pay/stores/sent-payments";

const SIGNATURE_A = signature(
  "2eQV3QW28jCTtWUjK8Fvc41Nq2k3i3iR9MXja1fBynPhmLy6qt1LBGAyfgeGtMy1zDEEeXZb2e1T3tswtE648C6v",
);
const SIGNATURE_B = signature(
  "BVyRxLQLRMQuW3rishL3MLF97KVXCkX2ebwZhEunC5o5ZTUHXJamkonoSpdk79Rt7uLkF14VCT3TgUm7ynCaG9g",
);

describe("findSentPayment", () => {
  const reference = createReference();

  it("finds the payment sent for the charge's first reference", () => {
    const payments: SentPayment[] = [
      { reference: createReference(), signature: SIGNATURE_A, confirmed: true },
      { reference, signature: SIGNATURE_B, confirmed: false },
    ];

    expect(
      findSentPayment(payments, { reference: [reference, createReference()] }),
    ).toEqual(payments[1]);
  });

  it("prefers the last payment sent for it", () => {
    const payments: SentPayment[] = [
      { reference, signature: SIGNATURE_A, confirmed: false },
      { reference, signature: SIGNATURE_B, confirmed: true },
    ];

    expect(findSentPayment(payments, { reference: [reference] })).toEqual(
      payments[1],
    );
  });

  it("returns null for another charge or no reference", () => {
    const payments: SentPayment[] = [
      { reference, signature: SIGNATURE_A, confirmed: true },
    ];

    expect(
      findSentPayment(payments, { reference: [createReference()] }),
    ).toBeNull();
    expect(findSentPayment(payments, { reference: [] })).toBeNull();
  });
});

describe("recordHeightBound", () => {
  afterEach(() => {
    sentPayments.clear();
  });

  it("records the attempt again with the bound, in decimal", () => {
    const reference = createReference();
    recordSentPayment({ reference: [reference] }, SIGNATURE_A, false);
    const [sent] = sentPayments.getSnapshot();
    if (sent === undefined) throw new Error("not recorded");

    recordHeightBound(sent, 2n ** 63n);

    expect(
      findSentPayment(sentPayments.getSnapshot(), { reference: [reference] }),
    ).toEqual({
      reference,
      signature: SIGNATURE_A,
      confirmed: false,
      heightBound: "9223372036854775808",
    });
  });
});

describe("paymentHistory", () => {
  it("lists the newest first, once per transaction, as last recorded", () => {
    const reference = createReference();
    const uncertain: SentPayment = {
      reference,
      signature: SIGNATURE_A,
      confirmed: false,
    };
    const confirmed: SentPayment = { ...uncertain, confirmed: true };
    const later: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_B,
      confirmed: true,
    };

    expect(paymentHistory([uncertain, confirmed, later])).toEqual([
      later,
      confirmed,
    ]);
  });
});

describe("parseSentPayment", () => {
  const stored = {
    reference: createReference(),
    signature: SIGNATURE_A,
    confirmed: true,
  };
  const details = {
    sentAt: 1_765_000_000_000,
    amount: "3500000",
    merchantName: "Cafetería Central",
    message: "Coffee and toast",
  };

  it("reads a payment with the details the history shows", () => {
    expect(parseSentPayment({ ...stored, details })).toEqual({
      ...stored,
      details,
    });
  });

  it("reads what older versions stored, without details", () => {
    expect(parseSentPayment(stored)).toEqual(stored);
  });

  it("keeps a payment whose details are unreadable: it still guards the charge", () => {
    expect(
      parseSentPayment({ ...stored, details: { ...details, amount: -1 } }),
    ).toEqual({ ...stored, details: undefined });
  });

  it("drops anything that isn't a payment", () => {
    expect(parseSentPayment({ ...stored, signature: "nope" })).toBeNull();
  });
});
