import { describe, expect, it } from "vitest";

import { utcDay } from "#/lib/day";

describe("utcDay", () => {
  it.each([
    ["2026-12-20T00:00:00.000Z", "2026-12-20"],
    ["2026-12-20T23:59:59.999Z", "2026-12-20"],
    // Already the 21st in Spain.
    ["2026-12-21T00:30:00.000+01:00", "2026-12-20"],
  ])("gives %s the day %s", (date, day) => {
    expect(utcDay(new Date(date))).toBe(day);
  });
});
