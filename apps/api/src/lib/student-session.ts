import { type AccountNumber, isAccountNumber } from "#/lib/account-number";
import { createSignedTokens, type SignedTokens } from "#/lib/signed-token";

/**
 * A student's session (`sub` = account number, never the address). Apart from
 * `SessionKind`, whose sessions name an address and whose type
 * `@repo/api-client` maps. #106 replaces it with revocable sessions.
 */
export type StudentSessions = SignedTokens<AccountNumber>;

export function createStudentSessions(key: Uint8Array): StudentSessions {
  return createSignedTokens({
    key,
    audience: "uallet-student",
    ttlSeconds: 60 * 60,
    isSubject: isAccountNumber,
  });
}
