import { createHash, randomBytes } from "node:crypto";

/**
 * What the database keeps of a secret token. Of the text as is, so another
 * encoding of the same bytes isn't found. No key: 32 random bytes can't be
 * guessed.
 */
export function hashSecretToken(token: string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(token).digest());
}

/** 32 random bytes in base64url, for session tokens and nonces. */
export function newSecretToken(): { token: string; hash: Uint8Array } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashSecretToken(token) };
}
