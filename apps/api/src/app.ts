import { Elysia } from "elysia";
import { createRemoteJWKSet } from "jose";

import { PAYMENT_TOKEN } from "@repo/payments/config";

import { ENV } from "#/config/env";
import { RATE_LIMITS } from "#/config/rate-limits";
import { createMerchantLookup } from "#/lib/merchant-lookup";
import { createRateLimiter } from "#/lib/rate-limit";
import { createSessionTokens } from "#/lib/session-token";
import {
  createAccountSource,
  createLatestBlockhashSource,
} from "#/lib/solana-rpc";
import { merchantAuth } from "#/plugins/merchant-auth";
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
const findMerchant = createMerchantLookup({
  fetchAccount: createAccountSource(ENV.solanaRpcUrl),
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
      limits: {
        session: createRateLimiter(RATE_LIMITS.session),
        merchantSession: createRateLimiter(RATE_LIMITS.merchantSession),
        registryReads: createRateLimiter(RATE_LIMITS.registryReads),
      },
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
      limit: createRateLimiter(RATE_LIMITS.pay),
    }),
  )
  .use(
    merchantRoutes({
      merchantAuth: merchantAuth({ sessions: merchantSessions, findMerchant }),
    }),
  );

export type App = typeof app;

export type { SessionKind } from "#/lib/session-token";
