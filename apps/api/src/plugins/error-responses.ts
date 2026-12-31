import { Elysia, t } from "elysia";

export function errorResponse<const Codes extends [string, ...string[]]>(
  codes: Codes,
) {
  return t.Object({ error: t.UnionEnum(codes) });
}

/**
 * An unexpected error answers `internal_error`: Elysia would send its message,
 * and Postgres' or the RPC's can carry data. The request log keeps the error.
 */
export const errorResponses = new Elysia({ name: "error-responses" }).onError(
  { as: "scoped" },
  ({ code, error, set, status }) => {
    if (code === "PARSE" || (code === "VALIDATION" && error.type === "body")) {
      return status(400, { error: "invalid_body" as const });
    }
    if (code === "VALIDATION" && error.type === "query") {
      return status(400, { error: "invalid_query" as const });
    }
    // Not a thrown `status()`, which isn't an `Error`.
    if (error instanceof Error && set.status === 500) {
      return status(500, { error: "internal_error" as const });
    }
    return undefined;
  },
);
