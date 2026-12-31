import { describe, expect, it } from "vitest";

import { loginChallenge } from "./passkey-challenge";

const NONCE = "abcdefghijklmnopqrstuvwxyzABCDEFGH012345-_9";

describe("loginChallenge", () => {
  it("is this exact text", () => {
    expect(new TextDecoder().decode(loginChallenge(NONCE))).toBe(
      `uallet:login:v1:${NONCE}`,
    );
  });

  it("is longer than a Swig challenge's 32 bytes", () => {
    expect(loginChallenge(NONCE).length).toBeGreaterThan(32);
  });

  it.each([
    ["nothing", ""],
    ["one character short", NONCE.slice(1)],
    ["one character long", `${NONCE}a`],
    ["padding", `${NONCE.slice(1)}=`],
    ["plain base64", `${NONCE.slice(1)}+`],
    ["a newline after it", `${NONCE}\n`],
  ])("refuses a nonce with %s", (_, nonce) => {
    expect(() => loginChallenge(nonce)).toThrow(RangeError);
  });
});
