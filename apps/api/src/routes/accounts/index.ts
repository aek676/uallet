import { Elysia } from "elysia";

import { WALLETS_PER_DAY_WARNING } from "#/config/wallets";
import type { EmailProofAuth } from "#/plugins/email-proof-auth";
import { errorResponses } from "#/plugins/error-responses";
import type { RateLimitPlugin } from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import type { StudentAuth, StudentCookie } from "#/plugins/student-auth";
import {
  type AccountDeletionService,
  parseDeletionRequest,
} from "#/routes/accounts/deletion-service";
import type { EmailCodeService } from "#/routes/accounts/email-code-service";
import { AccountsModel } from "#/routes/accounts/model";
import {
  parseLoginRequest,
  type StudentSessionService,
} from "#/routes/accounts/session-service";
import {
  parseWalletRequest,
  type StudentWalletService,
} from "#/routes/accounts/wallet-service";

export type AccountsRoutesDeps = {
  emailCodes: EmailCodeService;
  wallets: StudentWalletService;
  sessions: StudentSessionService;
  deletion: AccountDeletionService;
  studentCookie: StudentCookie;
  studentAuth: StudentAuth;
  emailProofAuth: EmailProofAuth;
  rateLimit: RateLimitPlugin;
};

/**
 * No `rateLimit` for the codes or the login: their services spend those limits
 * (see `createEmailCodeBudget` and `createLoginBudget`). Never log the email,
 * the code or the account: the line's time would say when the account was
 * created. Nor anything of a wallet or a session: addresses, keys, credential
 * ids, nonces, tokens, signatures or the RPC's errors.
 */
export function accountsRoutes({
  emailCodes,
  wallets,
  sessions,
  deletion,
  studentCookie,
  studentAuth,
  emailProofAuth,
  rateLimit,
}: AccountsRoutesDeps) {
  return new Elysia({ prefix: "/accounts" })
    .use(requestLogging)
    .use(errorResponses)
    .use(emailProofAuth)
    .use(studentAuth)
    .use(rateLimit)
    .post(
      "/email-codes",
      async ({ body, log, set, status }) => {
        const result = await emailCodes.requestCode(body.email, body.locale);
        if (!result.ok) {
          switch (result.error) {
            case "invalid_email":
              return status(400, { error: result.error });
            case "rate_limited":
              set.headers["retry-after"] = String(result.retryAfter);
              log.warn(
                { retryAfter: result.retryAfter },
                "Email codes limited",
              );
              return status(429, { error: result.error });
            case "email_unavailable":
              log.error(
                {
                  code: result.cause.code,
                  responseCode: result.cause.responseCode,
                },
                "Couldn't send an email code",
              );
              return status(503, { error: result.error });
          }
        }
        log.info("Email code sent");
        return { expiresAt: result.expiresAt.toISOString() };
      },
      {
        body: AccountsModel.codeBody,
        response: {
          200: AccountsModel.codeResponse,
          400: AccountsModel.codeInvalid,
          429: AccountsModel.rateLimited,
          503: AccountsModel.codeUnavailable,
        },
      },
    )
    .post(
      "/email-codes/check",
      async ({ body, log, set, status }) => {
        const result = await emailCodes.checkCode(body.email, body.code);
        if (!result.ok) {
          switch (result.error) {
            case "invalid_email":
            case "code_expired":
              return status(400, { error: result.error });
            case "rate_limited":
              set.headers["retry-after"] = String(result.retryAfter);
              log.warn(
                { retryAfter: result.retryAfter },
                "Code checks limited",
              );
              return status(429, { error: result.error });
            case "wrong_code":
              log.info("Wrong email code");
              return status(400, { error: result.error });
            case "code_out_of_checks":
              log.info("Email code out of checks");
              return status(400, { error: result.error });
          }
        }
        // Not whether it created the account: the line's time would say when.
        log.info("Email code accepted");
        return {
          token: result.proof.token,
          expiresAt: result.proof.expiresAt.toISOString(),
        };
      },
      {
        body: AccountsModel.checkBody,
        response: {
          200: AccountsModel.checkResponse,
          400: AccountsModel.checkInvalid,
          429: AccountsModel.rateLimited,
        },
      },
    )
    .get(
      "/wallet",
      async ({ account, log, status }) => {
        const result = await wallets.prepare(account);
        if (!result.ok) {
          switch (result.error) {
            case "invalid_proof":
              return status(401, { error: result.error });
            case "wallet_exists":
              return status(409, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { operation: result.operation, code: result.code },
                "Couldn't read the chain",
              );
              return status(503, { error: result.error });
          }
        }
        return {
          config: result.config,
          feePayer: result.feePayer,
          slot: result.slot.toString(),
        };
      },
      {
        emailProof: true,
        rateLimit: ["studentWallet"],
        response: {
          200: AccountsModel.wallet,
          401: AccountsModel.invalidProof,
          409: AccountsModel.walletExists,
          429: AccountsModel.rateLimited,
          503: AccountsModel.walletUnavailable,
        },
      },
    )
    .post(
      "/wallet",
      async ({ account, body, cookie, log, set, status }) => {
        const request = parseWalletRequest(body);
        if (request === undefined) {
          return status(400, { error: "invalid_body" as const });
        }

        const result = await wallets.create(account, request);
        // Once a day: only one creation gets this count.
        if (
          "dailyCount" in result &&
          result.dailyCount === WALLETS_PER_DAY_WARNING
        ) {
          log.warn({ count: result.dailyCount }, "Near the daily wallet limit");
        }
        if (!result.ok) {
          switch (result.error) {
            case "invalid_passkey":
            case "invalid_signature":
            case "signature_expired":
              return status(400, { error: result.error });
            case "invalid_proof":
              return status(401, { error: result.error });
            case "wallet_exists":
            case "passkey_in_use":
              return status(409, { error: result.error });
            case "daily_limit_reached":
              set.headers["retry-after"] = String(result.retryAfter);
              log.warn(
                { retryAfter: result.retryAfter },
                "Daily wallet limit reached",
              );
              return status(429, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { operation: result.operation, code: result.code },
                "Couldn't read the chain",
              );
              return status(503, { error: result.error });
            case "sponsor_unavailable":
              log.error(
                { code: result.code },
                "The fee payer couldn't sign a wallet's creation",
              );
              return status(503, { error: result.error });
            case "not_confirmed":
              log.warn(
                { reason: result.reason, code: result.code },
                "A wallet's creation wasn't confirmed",
              );
              return status(503, { error: result.error });
          }
        }
        // Nothing else: the line's time is that of the creation on-chain.
        log.info("Student session opened");
        studentCookie.write(cookie, result.token);
        return { address: result.address };
      },
      {
        emailProof: true,
        rateLimit: ["studentWallet"],
        body: AccountsModel.walletBody,
        response: {
          200: AccountsModel.walletCreated,
          400: AccountsModel.walletInvalid,
          401: AccountsModel.invalidProof,
          409: AccountsModel.walletConflict,
          429: AccountsModel.walletLimited,
          503: AccountsModel.creationUnavailable,
        },
      },
    )
    .post(
      "/challenges",
      async () => {
        const { nonce, expiresAt } = await sessions.newChallenge();
        return { nonce, expiresAt: expiresAt.toISOString() };
      },
      {
        rateLimit: ["challenges"],
        response: {
          200: AccountsModel.challenge,
          429: AccountsModel.rateLimited,
        },
      },
    )
    .post(
      "/session",
      async ({ body, cookie, log, set, status }) => {
        const request = parseLoginRequest(body);
        if (request === undefined) {
          return status(400, { error: "invalid_body" as const });
        }

        const result = await sessions.login(request);
        if (!result.ok) {
          switch (result.error) {
            case "challenge_expired":
            case "invalid_signature":
              return status(400, { error: result.error });
            case "unknown_passkey":
              return status(404, { error: result.error });
            case "no_wallet":
              return status(409, { error: result.error });
            case "rate_limited":
              set.headers["retry-after"] = String(result.retryAfter);
              log.warn({ retryAfter: result.retryAfter }, "Logins limited");
              return status(429, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { operation: result.operation, code: result.code },
                "Couldn't read the chain",
              );
              return status(503, { error: result.error });
          }
        }
        log.info("Student session opened");
        studentCookie.write(cookie, result.token);
        return { address: result.address, email: result.email };
      },
      {
        body: AccountsModel.sessionBody,
        response: {
          200: AccountsModel.session,
          400: AccountsModel.loginInvalid,
          404: AccountsModel.unknownPasskey,
          409: AccountsModel.noWallet,
          429: AccountsModel.rateLimited,
          503: AccountsModel.walletUnavailable,
        },
      },
    )
    .get(
      "/session",
      async ({ account, cookie, sessionToken, status }) => {
        // No RPC: the app opens with it, even when the chain can't be read.
        const student = await sessions.read(account);
        if (student === undefined) {
          return status(401, { error: "invalid_session" as const });
        }
        await sessions.extend(sessionToken);
        studentCookie.write(cookie, sessionToken);
        return student;
      },
      {
        student: true,
        rateLimit: ["studentSession"],
        response: {
          200: AccountsModel.session,
          401: AccountsModel.invalidSession,
          429: AccountsModel.rateLimited,
        },
      },
    )
    .delete(
      "/session",
      async ({ cookie }) => {
        // No session or limit needed: it only deletes a row that exists.
        const token = studentCookie.read(cookie);
        if (token !== undefined) await sessions.close(token);
        studentCookie.clear(cookie);
        return { ok: true as const };
      },
      { response: { 200: AccountsModel.sessionClosed } },
    )
    .post(
      // A POST, not a `DELETE` with a body, which proxies may drop.
      "/deletion",
      async ({ account, body, cookie, log, status }) => {
        const request = parseDeletionRequest(body);
        if (request === undefined) {
          return status(400, { error: "invalid_body" as const });
        }

        const result = await deletion.deleteAccount(account, request);
        if (!result.ok) {
          switch (result.error) {
            case "challenge_expired":
            case "invalid_signature":
              return status(400, { error: result.error });
            case "invalid_session":
              return status(401, { error: result.error });
            case "no_wallet":
            case "balance_not_zero":
              return status(409, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { operation: result.operation, code: result.code },
                "Couldn't read the chain",
              );
              return status(503, { error: result.error });
          }
        }
        // Nothing else: nothing that says whose it was.
        log.info("Account deleted");
        studentCookie.clear(cookie);
        return { ok: true as const };
      },
      {
        student: true,
        rateLimit: ["accountDeletion"],
        body: AccountsModel.deletionBody,
        response: {
          200: AccountsModel.deleted,
          400: AccountsModel.deletionInvalid,
          401: AccountsModel.invalidSession,
          409: AccountsModel.deletionConflict,
          429: AccountsModel.rateLimited,
          503: AccountsModel.walletUnavailable,
        },
      },
    );
}
