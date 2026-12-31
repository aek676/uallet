import { type AccountNumber, isAccountNumber } from "#/lib/account-number";
import {
  createSignedTokens,
  type SignedToken,
  type SignedTokens,
} from "#/lib/signed-token";

export type EmailProof = SignedToken;

/**
 * Says that whoever holds it typed the right code for the account's email in
 * the last 15 minutes: what signing up, changing phones and recovering a
 * wallet start from (`sub` = account number).
 */
export type EmailProofs = SignedTokens<AccountNumber>;

export function createEmailProofs(key: Uint8Array): EmailProofs {
  return createSignedTokens({
    key,
    audience: "uallet-email",
    ttlSeconds: 15 * 60,
    isSubject: isAccountNumber,
  });
}
