import type { EmailProofs } from "#/lib/email/proof";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import { type RateLimiters, rateLimit } from "#/plugins/rate-limit";
import { createStudentCookie, studentAuth } from "#/plugins/student-auth";
import type { AccountDeletionService } from "#/routes/accounts/deletion-service";
import type { StudentSessionService } from "#/routes/accounts/session-service";
import type { StudentWalletService } from "#/routes/accounts/wallet-service";

const unused = () => Promise.reject(new Error("Not a test of wallets"));

export const unusedWallets: StudentWalletService = {
  prepare: unused,
  create: unused,
};

export const unusedDeletion: AccountDeletionService = {
  deleteAccount: unused,
};

/** The wallet and session routes' dependencies, for the tests of the email codes. */
export function unusedWalletDeps(proofs: EmailProofs, limiters: RateLimiters) {
  const sessions: StudentSessionService = {
    newChallenge: unused,
    login: unused,
    open: unused,
    findSession: unused,
    read: unused,
    extend: unused,
    close: unused,
    deleteExpiredChallenges: unused,
    deleteExpiredSessions: unused,
  };
  const studentCookie = createStudentCookie({ secure: false });
  return {
    wallets: unusedWallets,
    sessions,
    deletion: unusedDeletion,
    studentCookie,
    studentAuth: studentAuth(studentCookie, unused),
    emailProofAuth: emailProofAuth(proofs),
    rateLimit: rateLimit(limiters),
  };
}
