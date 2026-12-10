import { describe, expect, it } from "vitest";

import { resolveSentPayment } from "#/features/pay/utils/sent-payment-outcome";

const SLOT = 1_000n;
const BOUND = 5_000n;
/** The first finalized height past which an attempt bounded by `BOUND` can't land. */
const PAST = BOUND + 301n;
const finalized = (blockHeight = PAST) => ({ slot: SLOT, blockHeight });
const notFound = (slot = SLOT) => ({ slot, value: null });

describe("resolveSentPayment", () => {
  it.each(["confirmed", "finalized"] as const)(
    "says landed when it's %s without error",
    (confirmationStatus) => {
      expect(
        resolveSentPayment({
          status: { slot: SLOT, value: { err: null, confirmationStatus } },
          finalized: finalized(),
          heightBound: BOUND,
        }),
      ).toBe("landed");
    },
  );

  it("says failed when it's confirmed with an error", () => {
    expect(
      resolveSentPayment({
        status: {
          slot: SLOT,
          value: {
            err: { InstructionError: [0, { Custom: 1 }] },
            confirmationStatus: "confirmed",
          },
        },
        finalized: finalized(BOUND),
        heightBound: null,
      }),
    ).toBe("failed");
  });

  it.each(["processed", null] as const)(
    "stays unknown while its confirmation is %s",
    (confirmationStatus) => {
      expect(
        resolveSentPayment({
          status: { slot: SLOT, value: { err: null, confirmationStatus } },
          finalized: finalized(),
          heightBound: BOUND,
        }),
      ).toBe("unknown");
    },
  );

  it.each([
    ["at finalized's slot", SLOT],
    ["at a later slot", SLOT + 5n],
  ])("says expired when it's not found %s past its bound", (_, slot) => {
    expect(
      resolveSentPayment({
        status: notFound(slot),
        finalized: finalized(),
        heightBound: BOUND,
      }),
    ).toBe("expired");
  });

  it.each([
    [
      "finalized hasn't passed its bound",
      notFound(),
      finalized(PAST - 1n),
      BOUND,
    ],
    [
      "the status is older than finalized",
      notFound(SLOT - 1n),
      finalized(),
      BOUND,
    ],
    ["there's no bound yet", notFound(), finalized(), null],
  ])(
    "stays unknown when it's not found and %s",
    (_, status, finalizedAt, heightBound) => {
      expect(
        resolveSentPayment({ status, finalized: finalizedAt, heightBound }),
      ).toBe("unknown");
    },
  );
});
