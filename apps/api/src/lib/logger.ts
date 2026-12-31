import {
  isSolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
} from "@solana/kit";
import { type LoggerOptions, pino } from "pino";

import { ENV } from "#/config/env";
import { rpcErrorCode } from "#/lib/solana-rpc";

/** The stack's frames, without the message it starts with. */
function framesOf({ message, stack }: Error): string | undefined {
  return stack
    ?.replace(message, () => "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .join("\n");
}

/** Solana's, Postgres' (`23505`), the system's (`ECONNREFUSED`)… */
function codeOf(error: Error): string | number | undefined {
  if (isSolanaError(error)) return rpcErrorCode(error);
  const code = "code" in error ? error.code : undefined;
  return typeof code === "string" || typeof code === "number"
    ? code
    : undefined;
}

/**
 * What's logged of an error: its type, name, code, the RPC's HTTP status and
 * where it was thrown, and the same of its causes. Never its message nor its other properties: Postgres'
 * carry the row's values, and the RPC's and Swig's, addresses.
 */
export function serializeError(err: unknown, maxCauses = 5): unknown {
  if (!(err instanceof Error)) return { type: typeof err };
  return {
    type: err.constructor.name,
    name: err.name,
    code: codeOf(err),
    // The RPC's: a 429 and a 500 have the same code.
    statusCode: isSolanaError(err, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)
      ? err.context.statusCode
      : undefined,
    stack: framesOf(err),
    cause:
      err.cause instanceof Error && maxCauses > 0
        ? serializeError(err.cause, maxCauses - 1)
        : undefined,
  };
}

/** Exported for the tests. */
export const logOptions = {
  level: ENV.logLevel,
  serializers: { err: (err: unknown) => serializeError(err) },
  hooks: {
    // Without a message, pino logs the error's, which `serializeError` omits.
    logMethod(args, method) {
      const [data, message] = args as unknown[];
      const hasError =
        data instanceof Error ||
        (typeof data === "object" && data !== null && "err" in data);
      if (hasError && message === undefined) {
        method.call(this, data, "Unexpected error");
      } else {
        method.apply(this, args);
      }
    },
  },
} satisfies LoggerOptions;

export const log = pino(logOptions);
