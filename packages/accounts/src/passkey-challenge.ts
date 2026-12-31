// The text a student's passkey signs for the API. The app builds it from the
// API's nonce, never the API, so a compromised one can't have a payment signed
// as a login. It's longer than a Swig challenge (payments, guardian), always a
// 32-byte hash, so no signature passes for the other. It names what it's for,
// so a login never deletes an account.

/** 32 bytes in base64url without padding. */
const NONCE = /^[A-Za-z0-9_-]{43}$/;

function passkeyChallenge(
  purpose: "login" | "delete",
  nonce: string,
): Uint8Array {
  if (!NONCE.test(nonce)) {
    throw new RangeError("A nonce is 32 bytes in base64url without padding");
  }
  return new TextEncoder().encode(`uallet:${purpose}:v1:${nonce}`);
}

/** The WebAuthn challenge of a login with the API's `nonce`. */
export function loginChallenge(nonce: string): Uint8Array {
  return passkeyChallenge("login", nonce);
}

/** The WebAuthn challenge of deleting the account with the API's `nonce`. */
export function deleteAccountChallenge(nonce: string): Uint8Array {
  return passkeyChallenge("delete", nonce);
}
