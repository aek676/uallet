import { Elysia, t } from "elysia";
import { afterEach, describe, expect, it, vi } from "vitest";

import { log } from "#/lib/logger";
import { errorResponses } from "#/plugins/error-responses";
import { requestLogging } from "#/plugins/request-logging";

const duplicateKey = Object.assign(
  new Error("duplicate key: (email)=(ana@ual.es)"),
  { code: "23505" },
);

const app = new Elysia()
  .use(requestLogging)
  .use(errorResponses)
  .get("/error", () => {
    throw new Error("a secret");
  })
  .get("/postgres", () => {
    throw duplicateKey;
  })
  .get("/status", ({ status }) => {
    // oxlint-disable-next-line typescript/only-throw-error -- Elysia's own way to answer from a helper
    throw status(409, { error: "taken" });
  })
  .post("/body", ({ body }) => body, { body: t.Object({ a: t.String() }) });

const get = (path: string) =>
  app.handle(new Request(`http://localhost${path}`));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("errorResponses", () => {
  it.each(["/error", "/postgres"])(
    "answers %s without the error's message",
    async (path) => {
      vi.spyOn(log, "error").mockImplementation(() => undefined);

      const response = await get(path);

      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({
        error: "internal_error",
      });
    },
  );

  it("still logs the error", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => undefined);

    await get("/postgres");

    // The request's line is logged after the response.
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ status: 500, err: duplicateKey }),
        "Request failed",
      );
    });
  });

  it("leaves a thrown status and a 404 alone", async () => {
    const thrown = await get("/status");

    expect(thrown.status).toBe(409);
    await expect(thrown.json()).resolves.toEqual({ error: "taken" });
    expect((await get("/nowhere")).status).toBe(404);
  });

  it("is 400 invalid_body for a body that doesn't match", async () => {
    const response = await app.handle(
      new Request("http://localhost/body", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_body" });
  });
});
