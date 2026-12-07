import { Elysia } from "elysia";
import { createRemoteJWKSet } from "jose";

import { PAYMENT_TOKEN } from "@repo/payments/config";

import { ENV } from "#/config/env";
import { createDatabase } from "#/lib/db/index";
import { createKeypairFeePayer } from "#/lib/fee-payer";
import { createMerchantLookup } from "#/lib/merchant-lookup";
import { createSessionTokens } from "#/lib/session-token";
import {
  createAccountSource,
  createFinalizedTransactionSource,
  createLatestBlockhashSource,
} from "#/lib/solana-rpc";
import { merchantAuth as createMerchantAuth } from "#/plugins/merchant-auth";
import {
  createChargeBudget,
  createRateLimiters,
  createSponsorBudget,
  rateLimit as createRateLimit,
} from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import { sessionAuth as createSessionAuth } from "#/plugins/session-auth";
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
const findMerchant = createMerchantLookup({
  fetchAccount: createAccountSource(ENV.solanaRpcUrl),
});

const merchantAuth = createMerchantAuth({
  sessions: merchantSessions,
  findMerchant,
});

// The fee payer's signer: it sponsors the payments `POST /pay/:reference` builds.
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

export const app = new Elysia()
  .use(requestLogging)
  .use(health)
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
  await db.destroy();
}

export type App = typeof app;

export type { SessionKind } from "#/lib/session-token";
