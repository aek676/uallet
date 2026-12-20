import { describe, expect, it } from "vitest";

import { createEmailCrypto, sameHash } from "#/lib/email-crypto";

const keys = {
  encryptionKey: new Uint8Array(32).fill(1),
  lookupKey: new Uint8Array(32).fill(2),
};
const emailCrypto = createEmailCrypto(keys);
const EMAIL = "ana@inlumine.ual.es";

describe("emailHmac", () => {
  it("is the same for the same email and key", () => {
    expect(emailCrypto.emailHmac(EMAIL)).toEqual(emailCrypto.emailHmac(EMAIL));
    expect(emailCrypto.emailHmac(EMAIL)).toHaveLength(32);
  });

  it("differs for another email", () => {
    expect(emailCrypto.emailHmac("ana@ual.es")).not.toEqual(
      emailCrypto.emailHmac(EMAIL),
    );
  });

  it("needs the key: another one gives another HMAC", () => {
    const other = createEmailCrypto({
      ...keys,
      lookupKey: new Uint8Array(32).fill(3),
    });

    expect(other.emailHmac(EMAIL)).not.toEqual(emailCrypto.emailHmac(EMAIL));
  });
});

describe("codeHash", () => {
  const emailHmac = emailCrypto.emailHmac(EMAIL);

  it("is the same for the same code and email", () => {
    expect(emailCrypto.codeHash(emailHmac, "123456")).toEqual(
      emailCrypto.codeHash(emailHmac, "123456"),
    );
  });

  it("differs for another code", () => {
    expect(emailCrypto.codeHash(emailHmac, "123457")).not.toEqual(
      emailCrypto.codeHash(emailHmac, "123456"),
    );
  });

  it("is bound to its email", () => {
    expect(
      emailCrypto.codeHash(emailCrypto.emailHmac("ana@ual.es"), "123456"),
    ).not.toEqual(emailCrypto.codeHash(emailHmac, "123456"));
  });

  it("isn't the HMAC of the same text as an email", () => {
    expect(emailCrypto.codeHash(new Uint8Array(), "")).not.toEqual(
      emailCrypto.emailHmac(""),
    );
  });
});

describe("encryptEmail", () => {
  const emailHmac = emailCrypto.emailHmac(EMAIL);

  it("decrypts back to the email", () => {
    const encrypted = emailCrypto.encryptEmail(EMAIL, emailHmac);

    expect(emailCrypto.decryptEmail(encrypted, emailHmac)).toBe(EMAIL);
  });

  it("doesn't contain the email", () => {
    const encrypted = Buffer.from(emailCrypto.encryptEmail(EMAIL, emailHmac));

    expect(encrypted.includes(Buffer.from("inlumine"))).toBe(false);
  });

  it("uses a new nonce each time", () => {
    expect(emailCrypto.encryptEmail(EMAIL, emailHmac)).not.toEqual(
      emailCrypto.encryptEmail(EMAIL, emailHmac),
    );
  });

  it("starts with its version and is longer than the database requires", () => {
    const encrypted = emailCrypto.encryptEmail("a", emailHmac);

    expect(encrypted[0]).toBe(1);
    expect(encrypted.byteLength).toBeGreaterThan(29);
  });

  it("doesn't decrypt for another account", () => {
    const encrypted = emailCrypto.encryptEmail(EMAIL, emailHmac);

    expect(() =>
      emailCrypto.decryptEmail(encrypted, emailCrypto.emailHmac("ana@ual.es")),
    ).toThrow(/unable to authenticate/);
  });

  it("doesn't decrypt once tampered with", () => {
    const encrypted = emailCrypto.encryptEmail(EMAIL, emailHmac);
    encrypted[20] = (encrypted[20] ?? 0) ^ 1;

    expect(() => emailCrypto.decryptEmail(encrypted, emailHmac)).toThrow(
      /unable to authenticate/,
    );
  });

  it("doesn't decrypt with another key", () => {
    const other = createEmailCrypto({
      ...keys,
      encryptionKey: new Uint8Array(32).fill(9),
    });

    expect(() =>
      other.decryptEmail(emailCrypto.encryptEmail(EMAIL, emailHmac), emailHmac),
    ).toThrow(/unable to authenticate/);
  });

  it("refuses an unknown version", () => {
    const encrypted = emailCrypto.encryptEmail(EMAIL, emailHmac);
    encrypted[0] = 2;

    expect(() => emailCrypto.decryptEmail(encrypted, emailHmac)).toThrow(
      /version 2/,
    );
  });
});

describe("createEmailCrypto", () => {
  it.each([
    ["encryption", { ...keys, encryptionKey: new Uint8Array(31) }],
    ["lookup", { ...keys, lookupKey: new Uint8Array(33) }],
  ])("refuses an %s key that isn't 32 bytes", (_, wrong) => {
    expect(() => createEmailCrypto(wrong)).toThrow(RangeError);
  });
});

describe("sameHash", () => {
  it("compares the bytes", () => {
    expect(sameHash(Uint8Array.of(1, 2), Uint8Array.of(1, 2))).toBe(true);
    expect(sameHash(Uint8Array.of(1, 2), Uint8Array.of(1, 3))).toBe(false);
  });

  it("is false for different lengths, without throwing", () => {
    expect(sameHash(Uint8Array.of(1), Uint8Array.of(1, 2))).toBe(false);
  });
});
