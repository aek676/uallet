import { describe, expect, it } from "vitest";

import { deleteAccountChallenge, loginChallenge } from "./passkey-challenge";

const NONCE = "abcdefghijklmnopqrstuvwxyzABCDEFGH012345-_9";

describe.each([
  ["login", loginChallenge],
  ["delete", deleteAccountChallenge],
])("the %s challenge", (purpose, challenge) => {
  it("is this exact text", () => {
    expect(new TextDecoder().decode(challenge(NONCE))).toBe(
      `uallet:${purpose}:v1:${NONCE}`,
    );
  });

  it("is longer than a Swig challenge's 32 bytes", () => {
    expect(challenge(NONCE).length).toBeGreaterThan(32);
  });

  it.each([
    ["nothing", ""],
    ["one character short", NONCE.slice(1)],
    ["one character long", `${NONCE}a`],
    ["padding", `${NONCE.slice(1)}=`],
    ["plain base64", `${NONCE.slice(1)}+`],
    ["a newline after it", `${NONCE}\n`],
  ])("refuses a nonce with %s", (_, nonce) => {
    expect(() => challenge(nonce)).toThrow(RangeError);
  });
});
