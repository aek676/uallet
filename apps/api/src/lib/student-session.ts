import { jwtVerify, SignJWT } from "jose";

import { type AccountNumber, isAccountNumber } from "#/lib/account-number";
import type { Session } from "#/lib/session-token";

const ISSUER = "uallet-api";
const AUDIENCE = "uallet-student";
const TTL_SECONDS = 60 * 60;

/**
 * A student's session: an HS256 JWT (`sub` = account number, never the
 * address) signed with the session key. Apart from `SessionKind`, whose
 * sessions name an address and whose type `@repo/api-client` maps. #106
 * replaces it with revocable sessions.
 */
export type StudentSessions = {
  sign(account: AccountNumber): Promise<Session>;
  verify(token: string): Promise<AccountNumber | undefined>;
};

export function createStudentSessions(key: Uint8Array): StudentSessions {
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
