import { Elysia } from "elysia";

import { bearerToken } from "#/lib/bearer";
import type { EmailProofs } from "#/lib/email/proof";

export function emailProofAuth(proofs: Pick<EmailProofs, "verify">) {
  return new Elysia().macro({
    emailProof: {
      async resolve({ headers, status }) {
        const token = bearerToken(headers["authorization"]);
        const account =
          token === undefined ? undefined : await proofs.verify(token);
        if (account === undefined) {
          return status(401, { error: "invalid_proof" as const });
        }
        return { account };
      },
    },
  });
}

export type EmailProofAuth = ReturnType<typeof emailProofAuth>;
