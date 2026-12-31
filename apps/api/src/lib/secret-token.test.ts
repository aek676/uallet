import { describe, expect, it } from "vitest";

import { hashSecretToken, newSecretToken } from "#/lib/secret-token";

describe("newSecretToken", () => {
  it("is 32 bytes in base64url, new each time", () => {
    const [a, b] = [newSecretToken(), newSecretToken()];

    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
  });

  it("comes with its hash", () => {
    const { token, hash } = newSecretToken();

    expect(hash).toEqual(hashSecretToken(token));
  });
});

describe("hashSecretToken", () => {
  it("is the SHA-256 of the text", () => {
    expect(hashSecretToken("abc").toHex()).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("tells apart two encodings of the same bytes", () => {
    // The last character's spare bits don't change the bytes.
    expect(hashSecretToken("AA")).not.toEqual(hashSecretToken("AB"));
  });
});
