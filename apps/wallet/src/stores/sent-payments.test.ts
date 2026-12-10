import { address, signature } from "@solana/kit";
import { afterEach, describe, expect, it } from "vitest";

import { createReference } from "@repo/payments/reference";

import {
  findSentPayment,
  recordHeightBound,
  recordLanded,
  recordNotPaid,
  recordSentPayment,
  parseSentPayment,
  paymentHistory,
  type SentPayment,
  type SentPaymentDetails,
  sentPayments,
} from "#/stores/sent-payments";

const SIGNATURE_A = signature(
  "2eQV3QW28jCTtWUjK8Fvc41Nq2k3i3iR9MXja1fBynPhmLy6qt1LBGAyfgeGtMy1zDEEeXZb2e1T3tswtE648C6v",
);
const SIGNATURE_B = signature(
  "BVyRxLQLRMQuW3rishL3MLF97KVXCkX2ebwZhEunC5o5ZTUHXJamkonoSpdk79Rt7uLkF14VCT3TgUm7ynCaG9g",
);
const SIGNATURE_C = signature(
  "99eUso3aSbE9tqGSTXzo3TLfKb9RkMTURrHKQ1K7Zh3BbeqPevr5E1iCbpTjqHuTFLtfxTTD5ekfVuZFzQyEQf8",
);
const PAYER = address("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
const OTHER_PAYER = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

function detailsAt(sentAt: number): SentPaymentDetails {
  return { payer: PAYER, sentAt, amount: "3500000", merchantName: "Cafetería" };
}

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

describe("recordLanded", () => {
  afterEach(() => {
    sentPayments.clear();
  });

  it("records the attempt again as confirmed, so the history says so", () => {
    const reference = createReference();
    recordSentPayment(
      { reference: [reference] },
      SIGNATURE_A,
      false,
      detailsAt(1),
    );
    const [sent] = sentPayments.getSnapshot();
    if (sent === undefined) throw new Error("not recorded");

    recordLanded(sent);

    expect(paymentHistory(sentPayments.getSnapshot(), PAYER)).toEqual([
      { ...sent, confirmed: true },
    ]);
  });
});

describe("recordNotPaid", () => {
  afterEach(() => {
    sentPayments.clear();
  });

  it("replaces the attempt, once, with how it ended", () => {
    const reference = createReference();
    recordSentPayment({ reference: [reference] }, SIGNATURE_A, false);
    const [sent] = sentPayments.getSnapshot();
    if (sent === undefined) throw new Error("not recorded");

    recordHeightBound(sent, 100n);
    recordNotPaid(sent, "expired");

    expect(sentPayments.getSnapshot()).toEqual([
      {
        reference,
        signature: SIGNATURE_A,
        confirmed: false,
        heightBound: "100",
        outcome: "expired",
      },
    ]);
  });

  it("survives another tab recording the height bound from an older copy", () => {
    const reference = createReference();
    recordSentPayment({ reference: [reference] }, SIGNATURE_A, false);
    const [stale] = sentPayments.getSnapshot();
    if (stale === undefined) throw new Error("not recorded");

    recordNotPaid(stale, "failed");
    recordHeightBound(stale, 100n);

    expect(sentPayments.getSnapshot()).toEqual([
      {
        reference,
        signature: SIGNATURE_A,
        confirmed: false,
        heightBound: "100",
        outcome: "failed",
      },
    ]);
  });

  it("never hides a later payment of the same charge", () => {
    const reference = createReference();
    recordSentPayment({ reference: [reference] }, SIGNATURE_A, false);
    const [unknown] = sentPayments.getSnapshot();
    if (unknown === undefined) throw new Error("not recorded");
    recordSentPayment({ reference: [reference] }, SIGNATURE_B, true);

    // Found not paid after the student paid again, from another tab.
    recordNotPaid(unknown, "failed");

    expect(
      findSentPayment(sentPayments.getSnapshot(), { reference: [reference] }),
    ).toEqual({ reference, signature: SIGNATURE_B, confirmed: true });
  });
});

describe("paymentHistory", () => {
  it("lists one per transaction, as last recorded", () => {
    const uncertain: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_A,
      confirmed: false,
      details: detailsAt(1),
    };
    const confirmed: SentPayment = { ...uncertain, confirmed: true };

    expect(paymentHistory([uncertain, confirmed], PAYER)).toEqual([confirmed]);
  });

  it("lists the newest sent first, whenever it was last recorded", () => {
    const earlier: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_A,
      confirmed: false,
      details: detailsAt(1),
    };
    const later: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_B,
      confirmed: true,
      details: detailsAt(2),
    };
    // Checking `earlier` again records it after `later`.
    const rechecked: SentPayment = { ...earlier, heightBound: "100" };

    expect(paymentHistory([earlier, later, rechecked], PAYER)).toEqual([
      later,
      rechecked,
    ]);
  });

  it("lists only the payer's payments", () => {
    const mine: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_A,
      confirmed: true,
      details: detailsAt(1),
    };
    const theirs: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_B,
      confirmed: true,
      details: { ...detailsAt(2), payer: OTHER_PAYER },
    };
    // An older version's record: nothing says whose it is.
    const unknown: SentPayment = {
      reference: createReference(),
      signature: SIGNATURE_C,
      confirmed: true,
    };

    expect(paymentHistory([mine, theirs, unknown], PAYER)).toEqual([mine]);
  });
});

describe("parseSentPayment", () => {
  const stored = {
    reference: createReference(),
    signature: SIGNATURE_A,
    confirmed: true,
  };
  const details = {
    payer: PAYER,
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

  it("reads how an unknown attempt ended", () => {
    expect(parseSentPayment({ ...stored, outcome: "failed" })).toEqual({
      ...stored,
      outcome: "failed",
    });
    expect(parseSentPayment({ ...stored, outcome: "landed" })).toBeNull();
  });

  it("reads what older versions stored, without details", () => {
    expect(parseSentPayment(stored)).toEqual(stored);
  });

  it.each([
    ["a negative amount", { ...details, amount: -1 }],
    ["no payer", { ...details, payer: undefined }],
    ["a time no date can hold", { ...details, sentAt: 8.64e15 + 1 }],
  ])(
    "keeps a payment whose details have %s: it still guards the charge",
    (_, unreadable) => {
      expect(parseSentPayment({ ...stored, details: unreadable })).toEqual({
        ...stored,
        details: undefined,
      });
    },
  );

  it("drops anything that isn't a payment", () => {
    expect(parseSentPayment({ ...stored, signature: "nope" })).toBeNull();
  });
});
