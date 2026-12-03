import { Elysia } from "elysia";

import { bearerToken } from "#/lib/bearer";
import type { FindMerchant } from "#/lib/merchant-lookup";
import type { SessionTokens } from "#/lib/session-token";
import { requestLogging } from "#/plugins/request-logging";

export type MerchantAuthDeps = {
  sessions: SessionTokens<"merchant">;
  findMerchant: FindMerchant;
};

export function merchantAuth({ sessions, findMerchant }: MerchantAuthDeps) {
  return new Elysia().use(requestLogging).macro({
    merchantAuth: {
      async resolve({ headers, log, status }) {
        const token = bearerToken(headers["authorization"]);
        const address =
          token === undefined ? undefined : await sessions.verify(token);
        if (address === undefined) {
          return status(401, { error: "invalid_session" as const });
        }

        const lookup = await findMerchant(address);
        if (!lookup.ok) {
          switch (lookup.error) {
            case "not_a_merchant":
              log.warn(
                { address, reason: lookup.reason },
                "Merchant session of an unregistered address",
              );
              return status(403, { error: lookup.error });
            case "rpc_unavailable":
              log.warn(
                { address, err: lookup.cause },
                "Couldn't read the merchant registry",
              );
              return status(503, { error: lookup.error });
          }
        }
        return { merchant: lookup.merchant, address };
      },
    },
  });
}

export type MerchantAuth = ReturnType<typeof merchantAuth>;
