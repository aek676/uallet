import { describe, expect, it } from "vitest";

import { type KeypadKey, pressKey } from "#/features/charge/utils/keypad";

function type(keys: readonly KeypadKey[], separator = ".", from = ""): string {
  return keys.reduce((amount, key) => pressKey(amount, key, separator), from);
}

describe("pressKey", () => {
  it("appends digits", () => {
    expect(type(["3", "5"])).toBe("35");
  });

  it("writes the language's separator once", () => {
    expect(type(["3", "separator", "5", "separator", "0"], ",")).toBe("3,50");
  });

  it("starts a separator with a 0", () => {
    expect(type(["separator", "5"])).toBe("0.5");
  });

  it("replaces a lone 0", () => {
    expect(type(["0", "0", "7"])).toBe("7");
  });

  it("keeps at most 2 decimals", () => {
    expect(type(["1", "separator", "2", "3", "4"])).toBe("1.23");
  });

  it("keeps at most 6 whole digits", () => {
    expect(type(["1", "2", "3", "4", "5", "6", "7"])).toBe("123456");
  });

  it("deletes the last character", () => {
    expect(type(["1", "separator", "delete", "delete", "delete"])).toBe("");
  });

  it("accepts either separator already typed", () => {
    expect(type(["5", "5", "separator"], ",", "1.")).toBe("1.55");
  });

  it("drops spaces typed around the amount", () => {
    expect(type(["2"], ",", " 1,5 ")).toBe("1,52");
  });
});
