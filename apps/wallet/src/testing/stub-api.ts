import { vi } from "vitest";

/** A failure to answer with, once: a status and code, or no response. */
export type Failure =
  | { status: number; error: string; retryAfter?: number }
  | "network";

export function json(body: unknown, status = 200, retryAfter?: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...(retryAfter !== undefined && { "retry-after": String(retryAfter) }),
    },
  });
}

/**
 * Stubs `fetch` with a fake API, which records each request as
 * `"METHOD /path"`: `vi.unstubAllGlobals()` afterwards.
 */
export function stubApi(
  answer: (route: string, body: unknown) => Response | Promise<Response>,
) {
  const api = {
    /** Answers for the next requests of a route, before the usual one. */
    failures: {} as Record<string, Failure[]>,
    requests: [] as { route: string; body: unknown }[],
  };

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname.replace(/^\/api/, "");
      const route = `${request.method} ${path}`;
      const text = await request.text();
      const body: unknown = text === "" ? undefined : JSON.parse(text);
      api.requests.push({ route, body });

      const failure = api.failures[route]?.shift();
      if (failure === "network") throw new TypeError("Failed to fetch");
      return failure
        ? json({ error: failure.error }, failure.status, failure.retryAfter)
        : answer(route, body);
    }),
  );
  return api;
}
