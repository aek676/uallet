import { describe, expect, it } from "vitest";

import { formatCountdown } from "#/features/charge/utils/countdown";

describe("formatCountdown", () => {
  it.each([
    [580_000, "9:40"],
    [600_000, "10:00"],
    [59_001, "1:00"],
    [5000, "0:05"],
    [1, "0:01"],
    [0, "0:00"],
    [-1000, "0:00"],
  ])("formats %d ms as %j", (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});
