import { describe, expect, it } from "vitest";

import { resolveSentPayment } from "#/features/pay/utils/sent-payment-outcome";

const LAST_VALID = 1_000n;

describe("resolveSentPayment", () => {
  it.each(["confirmed", "finalized"] as const)(
    "says landed when it's %s without error",
    (confirmationStatus) => {
      expect(
        resolveSentPayment({
          status: { err: null, confirmationStatus },
          blockHeight: LAST_VALID + 1n,
          lastValidBlockHeight: LAST_VALID,
        }),
      ).toBe("landed");
    },
  );

  it("says failed when it landed with an error", () => {
    expect(
      resolveSentPayment({
        status: {
          err: { InstructionError: [0, { Custom: 1 }] },
          confirmationStatus: "confirmed",
        },
        blockHeight: LAST_VALID,
        lastValidBlockHeight: LAST_VALID,
      }),
    ).toBe("failed");
  });

  it("stays unknown while it's only processed", () => {
    expect(
      resolveSentPayment({
        status: { err: null, confirmationStatus: "processed" },
        blockHeight: LAST_VALID + 1n,
        lastValidBlockHeight: LAST_VALID,
      }),
    ).toBe("unknown");
  });

  it("says expired when it never landed and its blockhash expired", () => {
    expect(
      resolveSentPayment({
        status: null,
        blockHeight: LAST_VALID + 1n,
        lastValidBlockHeight: LAST_VALID,
      }),
    ).toBe("expired");
  });

  it.each([
    ["its blockhash is still valid", LAST_VALID, LAST_VALID],
    ["its last valid height wasn't recorded", LAST_VALID + 1n, undefined],
  ])(
    "stays unknown when it hasn't landed and %s",
    (_, blockHeight, lastValidBlockHeight) => {
      expect(
        resolveSentPayment({ status: null, blockHeight, lastValidBlockHeight }),
      ).toBe("unknown");
    },
  );
});
