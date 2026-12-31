import { Elysia } from "elysia";
import { createRemoteJWKSet } from "jose";

import { PAYMENT_TOKEN } from "@repo/payments/config";

import { ENV } from "#/config/env";
import { createDatabase } from "#/lib/db/index";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { createSmtpSender } from "#/lib/email/sender";
import { createKeypairFeePayer } from "#/lib/fee-payer";
import { createMerchantLookup } from "#/lib/merchant-lookup";
import { createSessionTokens } from "#/lib/session-token";
import {
  createAccountSource,
  createFinalizedTransactionSource,
  createLatestBlockhashSource,
  createSlotSource,
  createTransactionSender,
} from "#/lib/solana-rpc";
import { createWalletAddresses } from "#/lib/wallet-address";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import { merchantAuth as createMerchantAuth } from "#/plugins/merchant-auth";
import {
  createChargeBudget,
  createEmailCodeBudget,
  createEmailCodeCheckBudget,
  createLoginBudget,
  createRateLimiters,
  createSponsorBudget,
  rateLimit as createRateLimit,
} from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import { sessionAuth as createSessionAuth } from "#/plugins/session-auth";
import {
  createStudentCookie,
  studentAuth as createStudentAuth,
} from "#/plugins/student-auth";
import { createAccountDeletionService } from "#/routes/accounts/deletion-service";
import { createEmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createAccountsRepository } from "#/routes/accounts/repository";
import { createStudentSessionService } from "#/routes/accounts/session-service";
import { createStudentWalletService } from "#/routes/accounts/wallet-service";
import { authRoutes } from "#/routes/auth/index";
import { createIdTokenVerifier } from "#/routes/auth/service";
import { chargesRoutes } from "#/routes/charges/index";
import { createChargesRepository } from "#/routes/charges/repository";
import { createChargesService } from "#/routes/charges/service";
import { health } from "#/routes/health/index";
import { merchantRoutes } from "#/routes/merchant/index";
import { payRoutes } from "#/routes/pay/index";
import {
  createChargeReader,
  createStoredPaymentBuilder,
} from "#/routes/pay/service";
import { walletRoutes } from "#/routes/wallet/index";

const sessions = createSessionTokens({ key: ENV.sessionKey, kind: "wallet" });
const sessionAuth = createSessionAuth(sessions);
const merchantSessions = createSessionTokens({
  key: ENV.sessionKey,
  kind: "merchant",
});
const limiters = createRateLimiters();
const rateLimit = createRateLimit(limiters);
const chargeBudget = createChargeBudget(limiters);
const sponsorBudget = createSponsorBudget(limiters);
const fetchAccount = createAccountSource(ENV.solanaRpcUrl);
const findMerchant = createMerchantLookup({ fetchAccount });

const merchantAuth = createMerchantAuth({
  sessions: merchantSessions,
  findMerchant,
});

export const feePayer = await createKeypairFeePayer(ENV.feePayerKeypair);

const db = createDatabase(ENV.databaseUrl);
const getLatestBlockhash = createLatestBlockhashSource(ENV.solanaRpcUrl);
const getTransaction = createFinalizedTransactionSource(ENV.solanaRpcUrl);
const charges = createChargesRepository(db);
const chargesService = createChargesService({
  charges,
  token: PAYMENT_TOKEN,
  paymentRequestUrl: ENV.paymentRequestUrl,
  getTransaction,
});

const emailSender = createSmtpSender(ENV.smtp);
const accountsRepository = createAccountsRepository(db);
const emailProofs = createEmailProofs(ENV.sessionKey);
const emailCrypto = createEmailCrypto(ENV.emailKeys);
export const emailCodes = createEmailCodeService({
  accounts: accountsRepository,
  emailCrypto,
  emailSender,
  emailProofs,
  codeBudget: createEmailCodeBudget(limiters),
  checkBudget: createEmailCodeCheckBudget(limiters),
});
const walletAddresses = createWalletAddresses(ENV.studentWalletSecret);
export const studentSessions = createStudentSessionService({
  accounts: accountsRepository,
  walletAddresses,
  fetchAccount,
  emailCrypto,
  loginBudget: createLoginBudget(limiters),
});
const studentCookie = createStudentCookie({ secure: ENV.secureCookies });
const studentWallets = createStudentWalletService({
  accounts: accountsRepository,
  walletAddresses,
  fetchAccount,
  getSlot: createSlotSource(ENV.solanaRpcUrl),
  getLatestBlockhash,
  feePayer,
  sendAndConfirm: createTransactionSender(ENV.solanaRpcUrl),
  studentSessions,
  token: PAYMENT_TOKEN,
});

export const app = new Elysia()
  .use(requestLogging)
  .use(health)
  .use(
    accountsRoutes({
      emailCodes,
      wallets: studentWallets,
      sessions: studentSessions,
      deletion: createAccountDeletionService({
        accounts: accountsRepository,
        walletAddresses,
        fetchAccount,
        token: PAYMENT_TOKEN,
      }),
      studentCookie,
      studentAuth: createStudentAuth(
        studentCookie,
        studentSessions.findSession,
      ),
      emailProofAuth: emailProofAuth(emailProofs),
      rateLimit,
    }),
  )
  .use(
    authRoutes({
      verifyIdToken: createIdTokenVerifier({
        jwks: createRemoteJWKSet(new URL(ENV.web3Auth.jwksUrl)),
        audience: ENV.web3Auth.clientId,
        issuer: ENV.web3Auth.issuer,
      }),
      sessions,
      merchantSessions,
      findMerchant,
      rateLimit,
    }),
  )
  .use(walletRoutes({ sessionAuth }))
  .use(
    payRoutes({
      buildStoredPayment: createStoredPaymentBuilder({
        charges,
        getLatestBlockhash,
        token: PAYMENT_TOKEN,
        findMerchant,
        feePayer,
        sponsorBudget,
      }),
      readCharge: createChargeReader({ charges, findMerchant }),
      reportPayment: chargesService.reportPayment,
      sessionAuth,
      rateLimit,
      chargeBudget,
    }),
  )
  .use(merchantRoutes({ merchantAuth }))
  .use(
    chargesRoutes({
      charges: chargesService,
      merchantAuth,
      rateLimit,
    }),
  );

export async function closeDependencies(): Promise<void> {
  emailSender.close();
  await db.destroy();
}

export type App = typeof app;

export type { SessionKind } from "#/lib/session-token";
