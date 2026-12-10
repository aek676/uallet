import { describe, expect, it } from "vitest";

import { resolveSentPayment } from "#/features/pay/utils/sent-payment-outcome";

const SLOT = 1_000n;
const EXPIRED = { slot: SLOT, value: false };
const notFound = (slot = SLOT) => ({ slot, value: null });

describe("resolveSentPayment", () => {
  it.each(["confirmed", "finalized"] as const)(
    "says landed when it's %s without error",
    (confirmationStatus) => {
      expect(
        resolveSentPayment({
          status: { slot: SLOT, value: { err: null, confirmationStatus } },
          blockhashValid: EXPIRED,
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
        blockhashValid: { slot: SLOT, value: true },
      }),
    ).toBe("failed");
  });

  it.each(["processed", null] as const)(
    "stays unknown while its confirmation is %s",
    (confirmationStatus) => {
      expect(
        resolveSentPayment({
          status: { slot: SLOT, value: { err: null, confirmationStatus } },
          blockhashValid: EXPIRED,
        }),
      ).toBe("unknown");
    },
  );

  it.each([
    ["at the same slot", SLOT],
    ["at a later slot", SLOT + 5n],
  ])(
    "says expired when it's not found %s as its blockhash expired",
    (_, slot) => {
      expect(
        resolveSentPayment({ status: notFound(slot), blockhashValid: EXPIRED }),
      ).toBe("expired");
    },
  );

  it.each([
    ["its blockhash is still valid", notFound(), { slot: SLOT, value: true }],
    [
      "the status is older than the blockhash check",
      notFound(SLOT - 1n),
      EXPIRED,
    ],
    ["its blockhash wasn't recorded", notFound(), null],
  ])(
    "stays unknown when it's not found and %s",
    (_, status, blockhashValid) => {
      expect(resolveSentPayment({ status, blockhashValid })).toBe("unknown");
    },
  );
});
