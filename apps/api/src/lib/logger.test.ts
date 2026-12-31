import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
} from "@solana/kit";
import { pino } from "pino";
import { describe, expect, it } from "vitest";

import { logOptions, serializeError } from "#/lib/logger";

/** Like pg's, which only `lib/db` can import. */
class DatabaseError extends Error {
  override name = "error";
  code = "23505";
  detail = "Key (email)=(ana@ual.es) already exists.";
}

function findAccount() {
  return new Error("a secret\n    at another secret");
}

describe("serializeError", () => {
  it("keeps a Postgres error's code, and none of the row's values", () => {
    const error = new DatabaseError("invalid input: ana@ual.es");

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({ type: "DatabaseError", code: "23505" });
    expect(JSON.stringify(serialized)).not.toContain("ana@");
  });

  it("keeps a Solana error's code and HTTP status, not the rest of its context", () => {
    // Kit freezes the context, which pino's own serializer throws on.
    const error = new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
      headers: new Headers(),
      message: "a secret",
      statusCode: 429,
    });

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({
      name: "SolanaError",
      code: SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
      statusCode: 429,
    });
    expect(JSON.stringify(serialized)).not.toContain("secret");
  });

  it("says where it was thrown, without a message of several lines", () => {
    const serialized = serializeError(findAccount());

    expect(serialized).toMatchObject({
      stack: expect.stringContaining("findAccount") as unknown,
    });
    expect(JSON.stringify(serialized)).not.toContain("secret");
  });

  it("does the same with the causes, even circular ones", () => {
    const cause = Object.assign(new Error("a secret"), {
      code: "ECONNREFUSED",
    });
    const error = new Error("another secret", { cause });
    cause.cause = error;

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({ cause: { code: "ECONNREFUSED" } });
    expect(JSON.stringify(serialized)).not.toContain("secret");
  });

  it("keeps only the type of what isn't an error", () => {
    expect(serializeError("a secret")).toEqual({ type: "string" });
  });
});

function createLogger() {
  const lines: string[] = [];
  const logger = pino(
    { ...logOptions, level: "info" },
    { write: (line: string) => lines.push(line) },
  );
  return { logger: logger.child({ reqId: "1" }), lines };
}

describe("log", () => {
  it("never uses an error's message as its own", () => {
    const { logger, lines } = createLogger();

    logger.error(new Error("a secret"));
    logger.error({ err: new Error("a secret") });

    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toContain('"msg":"Unexpected error"');
      expect(line).not.toContain("secret");
    }
  });

  it("keeps the message it's given", () => {
    const { logger, lines } = createLogger();

    logger.error({ err: new Error("a secret") }, "Request failed");
    logger.info("Started");

    expect(lines[0]).toContain('"msg":"Request failed"');
    expect(lines[0]).not.toContain("secret");
    expect(lines[1]).toContain('"msg":"Started"');
  });
});
