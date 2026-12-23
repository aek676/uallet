import type { EmailProofs } from "#/lib/email/proof";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import { type RateLimiters, rateLimit } from "#/plugins/rate-limit";
import type { StudentWalletService } from "#/routes/accounts/wallet-service";

const unused = () => Promise.reject(new Error("Not a test of wallets"));

/** The wallet routes' dependencies, for the tests of the email codes. */
export function unusedWalletDeps(proofs: EmailProofs, limiters: RateLimiters) {
  const wallets: StudentWalletService = { prepare: unused, create: unused };
  return {
    wallets,
    emailProofAuth: emailProofAuth(proofs),
    rateLimit: rateLimit(limiters),
  };
}
