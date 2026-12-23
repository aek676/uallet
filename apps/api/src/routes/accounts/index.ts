import { Elysia } from "elysia";

import { errorResponses } from "#/plugins/error-responses";
import { requestLogging } from "#/plugins/request-logging";
import { AccountsModel } from "#/routes/accounts/model";
import {
  type AccountsService,
  CodeExpired,
  EmailUnavailable,
  InvalidEmail,
  OutOfChecks,
  RateLimited,
  WrongCode,
} from "#/routes/accounts/service";

export type AccountsRoutesDeps = { accounts: AccountsService };

/**
 * Email codes, before there's a session or an address: their limits are spent
 * in the service, by email and for everybody (see `createEmailCodeBudget`).
 * No log line has the email, the code or the account: an account's log line
 * would carry the time it was created, which the database keeps only as a day.
 */
export function accountsRoutes({ accounts }: AccountsRoutesDeps) {
  return new Elysia({ prefix: "/accounts" })
    .use(requestLogging)
    .use(errorResponses)
    .post(
      "/email-codes",
      async ({ body, log, set, status }) => {
        const result = await accounts.requestCode(body.email, body.locale);
        if (result instanceof InvalidEmail) {
          return status(400, { error: "invalid_email" as const });
        }
        if (result instanceof RateLimited) {
          set.headers["retry-after"] = String(result.retryAfter);
          log.warn({ retryAfter: result.retryAfter }, "Email codes limited");
          return status(429, { error: "rate_limited" as const });
        }
        if (result instanceof EmailUnavailable) {
          log.error(
            {
              code: result.reason.code,
              responseCode: result.reason.responseCode,
            },
            "Couldn't send an email code",
          );
          return status(503, { error: "email_unavailable" as const });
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
        const result = await accounts.checkCode(body.email, body.code);
        if (result instanceof InvalidEmail) {
          return status(400, { error: "invalid_email" as const });
        }
        if (result instanceof RateLimited) {
          set.headers["retry-after"] = String(result.retryAfter);
          log.warn({ retryAfter: result.retryAfter }, "Code checks limited");
          return status(429, { error: "rate_limited" as const });
        }
        if (result instanceof WrongCode) {
          log.info("Wrong email code");
          return status(400, { error: "wrong_code" as const });
        }
        if (result instanceof OutOfChecks) {
          log.info("Email code out of checks");
          return status(400, { error: "code_out_of_checks" as const });
        }
        if (result instanceof CodeExpired) {
          return status(400, { error: "code_expired" as const });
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
    );
}
