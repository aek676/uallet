import { describe, expect, it } from "vitest";

import { isAccountNumber, newAccountNumber } from "#/lib/account-number";

describe("newAccountNumber", () => {
  it("is a new lowercase UUID each time", () => {
    const [a, b] = [newAccountNumber(), newAccountNumber()];

    expect(isAccountNumber(a)).toBe(true);
    expect(a).not.toBe(b);
  });
});

describe("isAccountNumber", () => {
  it.each([
    ["an uppercase UUID", "0B9C5E2A-3F4D-4C1B-9A8E-7D6F5E4C3B2A"],
    ["a UUID without dashes", "0b9c5e2a3f4d4c1b9a8e7d6f5e4c3b2a"],
    ["a number", "1"],
  ])("refuses %s", (_, value) => {
    expect(isAccountNumber(value)).toBe(false);
  });
});
