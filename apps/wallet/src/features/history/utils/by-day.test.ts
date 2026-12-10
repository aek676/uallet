import { signature } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { createReference } from "@repo/payments/reference";

import { byDay } from "#/features/history/utils/by-day";
import { formatDay } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import type { SentPayment } from "#/stores/sent-payments";

const SIGNATURE = signature(
  "2eQV3QW28jCTtWUjK8Fvc41Nq2k3i3iR9MXja1fBynPhmLy6qt1LBGAyfgeGtMy1zDEEeXZb2e1T3tswtE648C6v",
);

function sent(sentAt?: number): SentPayment {
  return {
    reference: createReference(),
    signature: SIGNATURE,
    confirmed: true,
    ...(sentAt !== undefined && {
      details: { sentAt, amount: "3500000", merchantName: "Cafetería" },
    }),
  };
}

const EVENING = new Date(2025, 2, 4, 18, 30).getTime();
const MORNING = new Date(2025, 2, 4, 9, 15).getTime();
const EARLIER = new Date(2025, 2, 2, 12, 0).getTime();

describe("byDay", () => {
  it("groups consecutive payments of the same day, in order", () => {
    const payments = [sent(EVENING), sent(MORNING), sent(EARLIER)];

    expect(byDay(payments)).toEqual([
      { label: formatDay(EVENING), payments: [payments[0], payments[1]] },
      { label: formatDay(EARLIER), payments: [payments[2]] },
    ]);
  });

  it("puts the payments without details last, wherever they were", () => {
    const payments = [sent(), sent(EVENING), sent()];

    expect(byDay(payments)).toEqual([
      { label: formatDay(EVENING), payments: [payments[1]] },
      {
        label: m.wallet_history_undated(),
        payments: [payments[0], payments[2]],
      },
    ]);
  });

  it("has no days without payments", () => {
    expect(byDay([])).toEqual([]);
  });
});
