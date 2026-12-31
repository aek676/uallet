import { jwtVerify, SignJWT } from "jose";

import { type AccountNumber, isAccountNumber } from "#/lib/account-number";

const ISSUER = "uallet-api";
const AUDIENCE = "uallet-email";
const TTL_SECONDS = 15 * 60;

export type EmailProof = { token: string; expiresAt: Date };

/**
 * Says that whoever holds it typed the right code for the account's email in
 * the last 15 minutes: what signing up, changing phones and recovering a
 * wallet start from. An HS256 JWT (`sub` = account number) signed with the
 * session key, under its own audience, so it never passes for a session.
 */
export type EmailProofs = {
  sign(account: AccountNumber): Promise<EmailProof>;
  verify(token: string): Promise<AccountNumber | undefined>;
};

export function createEmailProofs(key: Uint8Array): EmailProofs {
  if (key.byteLength < 32) {
    throw new Error("The session key must be at least 32 bytes");
  }

  return {
    async sign(account) {
      const issuedAt = Math.floor(Date.now() / 1000);
      const expiresAt = issuedAt + TTL_SECONDS;
      const token = await new SignJWT()
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(account)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt(issuedAt)
        .setExpirationTime(expiresAt)
        .sign(key);
      return { token, expiresAt: new Date(expiresAt * 1000) };
    },

    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["HS256"],
          issuer: ISSUER,
          audience: AUDIENCE,
          requiredClaims: ["sub", "exp"],
        });
        return payload.sub !== undefined && isAccountNumber(payload.sub)
          ? payload.sub
          : undefined;
      } catch {
        return undefined;
      }
    },
  };
}
