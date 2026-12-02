import { Elysia } from "elysia";
import { createRemoteJWKSet } from "jose";

import { PAYMENT_TOKEN } from "@repo/payments/config";

import { ENV } from "#/config/env";
import { createDatabase } from "#/lib/db/index";
import { createMerchantLookup } from "#/lib/merchant-lookup";
import { createSessionTokens } from "#/lib/session-token";
import {
  createAccountSource,
  createLatestBlockhashSource,
} from "#/lib/solana-rpc";
import { merchantAuth } from "#/plugins/merchant-auth";
import {
  createRateLimiters,
  rateLimit as createRateLimit,
} from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import { sessionAuth as createSessionAuth } from "#/plugins/session-auth";
import { authRoutes } from "#/routes/auth/index";
import { createIdTokenVerifier } from "#/routes/auth/service";
import { health } from "#/routes/health/index";
import { merchantRoutes } from "#/routes/merchant/index";
import { payRoutes } from "#/routes/pay/index";
import { createPaymentBuilder } from "#/routes/pay/service";
import { walletRoutes } from "#/routes/wallet/index";

const sessions = createSessionTokens({ key: ENV.sessionKey, kind: "wallet" });
const sessionAuth = createSessionAuth(sessions);
const merchantSessions = createSessionTokens({
  key: ENV.sessionKey,
  kind: "merchant",
});
const rateLimit = createRateLimit(createRateLimiters());
const findMerchant = createMerchantLookup({
  fetchAccount: createAccountSource(ENV.solanaRpcUrl),
});

const db = createDatabase(ENV.databaseUrl);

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
      buildPayment: createPaymentBuilder({
        getLatestBlockhash: createLatestBlockhashSource(ENV.solanaRpcUrl),
        token: PAYMENT_TOKEN,
      }),
      sessionAuth,
      rateLimit,
    }),
  )
  .use(
    merchantRoutes({
      merchantAuth: merchantAuth({ sessions: merchantSessions, findMerchant }),
    }),
  );

export async function closeDependencies(): Promise<void> {
  await db.destroy();
}

export type App = typeof app;

export type { SessionKind } from "#/lib/session-token";
