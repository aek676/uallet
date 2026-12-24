import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * What the database keeps instead of an email or a code. The keys live outside
 * it, so whoever steals only the database can't read the emails, find a known
 * one, or guess a code from its hash.
 */
export type EmailCrypto = {
  /** Finds the account by its email and keeps it unique: 32 bytes. */
  emailHmac(email: string): Uint8Array;
  /** The code, bound to its email: 32 bytes. */
  codeHash(emailHmac: Uint8Array, code: string): Uint8Array;
  /** The email, readable again only with the key and its own `emailHmac`. */
  encryptEmail(email: string, emailHmac: Uint8Array): Uint8Array;
  decryptEmail(encrypted: Uint8Array, emailHmac: Uint8Array): string;
};

export type EmailCryptoKeys = {
  /** AES-256-GCM, 32 bytes. */
  encryptionKey: Uint8Array;
  /** HMAC-SHA256 of emails and codes, 32 bytes. */
  lookupKey: Uint8Array;
};

/** The first byte of every encrypted email, for a future key or algorithm. */
const ENCRYPTION_VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/**
 * HMAC-SHA256 of `parts`, each preceded by its length so that no two lists of
 * parts are the same bytes, under a label that keeps one use of the key from
 * answering for another.
 */
function hmac(key: Uint8Array, label: string, ...parts: Uint8Array[]) {
  const mac = createHmac("sha256", key).update(`uallet ${label}\0`);
  for (const part of parts) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(part.byteLength);
    mac.update(length).update(part);
  }
  return new Uint8Array(mac.digest());
}

function checkKey(name: string, key: Uint8Array) {
  if (key.byteLength !== 32) {
    throw new RangeError(`${name} must be 32 bytes, got ${key.byteLength}`);
  }
}

export function createEmailCrypto({
  encryptionKey,
  lookupKey,
}: EmailCryptoKeys): EmailCrypto {
  checkKey("The email encryption key", encryptionKey);
  checkKey("The email lookup key", lookupKey);
  const utf8 = new TextEncoder();

  return {
    emailHmac(email) {
      return hmac(lookupKey, "email", utf8.encode(email));
    },

    codeHash(emailHmac, code) {
      return hmac(lookupKey, "email code", emailHmac, utf8.encode(code));
    },

    encryptEmail(email, emailHmac) {
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
      // Bound to its row: moved to another account, it doesn't decrypt.
      cipher.setAAD(emailHmac);
      const ciphertext = Buffer.concat([
        cipher.update(email, "utf8"),
        cipher.final(),
      ]);
      return new Uint8Array(
        Buffer.concat([
          Buffer.of(ENCRYPTION_VERSION),
          nonce,
          ciphertext,
          cipher.getAuthTag(),
        ]),
      );
    },

    decryptEmail(encrypted, emailHmac) {
      const bytes = Buffer.from(encrypted);
      if (bytes[0] !== ENCRYPTION_VERSION) {
        throw new Error(`Unknown email encryption version ${bytes[0]}`);
      }
      const nonce = bytes.subarray(1, 1 + NONCE_BYTES);
      const ciphertext = bytes.subarray(1 + NONCE_BYTES, -TAG_BYTES);
      const decipher = createDecipheriv("aes-256-gcm", encryptionKey, nonce);
      decipher.setAAD(emailHmac);
      decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}

/** Compares two hashes without leaking, by its time, where they differ. */
export function sameHash(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}
