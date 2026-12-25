import { afterEach, describe, expect, it, vi } from "vitest";

import { periodStart } from "#/features/sales/utils/period";

afterEach(() => {
  vi.unstubAllEnvs();
});

// December 2026: the 21st is a Monday, the 27th a Sunday.
describe("periodStart", () => {
  it.each([
    ["today", new Date(2026, 11, 24)],
    ["week", new Date(2026, 11, 21)],
    ["month", new Date(2026, 11, 1)],
  ] as const)("starts %s at local midnight", (period, start) => {
    expect(periodStart(period, new Date(2026, 11, 24, 18, 30))).toStrictEqual(
      start,
    );
  });

  it("keeps a Sunday in the week of the Monday before", () => {
    expect(periodStart("week", new Date(2026, 11, 27, 23, 59))).toStrictEqual(
      new Date(2026, 11, 21),
    );
  });

  it("starts a week on the Monday itself", () => {
    expect(periodStart("week", new Date(2026, 11, 21))).toStrictEqual(
      new Date(2026, 11, 21),
    );
  });

  it("goes back into the previous month and year", () => {
    expect(periodStart("week", new Date(2027, 0, 1, 12))).toStrictEqual(
      new Date(2026, 11, 28),
    );
  });

  it("starts at midnight across a clock change", () => {
    vi.stubEnv("TZ", "Europe/Madrid");
    // Clocks went forward on Sunday 29 March 2026.
    expect(periodStart("week", new Date(2026, 2, 29, 12))).toStrictEqual(
      new Date(2026, 2, 23),
    );
  });
});
