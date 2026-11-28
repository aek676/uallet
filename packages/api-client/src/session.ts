import type { Address } from "@solana/kit";

import { createApiClient, type ApiClient, type SessionKind } from "./client";

/**
 * Where the user's identity token comes from: the embedded wallet's login
 * today (Web3Auth), whatever proves the user's address later.
 */
export type IdTokenSource = {
  getIdToken(): Promise<string>;
};

export type ApiSessionParams = { identity: IdTokenSource; address: Address };

/**
 * The `/auth` route that opens each kind of session, and the statuses it
 * declares with an error code. A missing kind or an unknown route fails
 * type-checking; the statuses don't: keep them in sync with the API.
 */
const SESSION_ENDPOINTS = {
  wallet: { route: "session", errors: [400, 401, 429] },
  merchant: { route: "merchant-session", errors: [400, 401, 403, 429, 503] },
} satisfies Record<
  SessionKind,
  { route: keyof ApiClient["auth"]; errors: readonly number[] }
>;

type SessionRoute = (typeof SESSION_ENDPOINTS)[SessionKind]["route"];
type SessionFailure = NonNullable<
  Awaited<ReturnType<ApiClient["auth"][SessionRoute]["post"]>>["error"]
>;

export type ApiSessionsOptions = {
  /** The API's base URL: absolute, or a path resolved against the page. */
  baseUrl: string;
  kind: SessionKind;
};

export type ApiSession = {
  token: string;
  expiresAt: number;
};

export const SESSION_REFRESH_MARGIN_MS = 60_000;

export type ApiSessionErrorCode = Extract<
  SessionFailure["value"],
  { error: string }
>["error"];

export class ApiSessionError extends Error {
  readonly status: number | undefined;
  readonly code: ApiSessionErrorCode | undefined;
  /** On a 429 (`rate_limited`), how long the API asks to wait. */
  readonly retryAfterMs: number | undefined;

  constructor(
    message: string,
    {
      status,
      code,
      retryAfterMs,
      cause,
    }: {
      status?: number;
      code?: ApiSessionErrorCode;
      retryAfterMs?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause });
    this.name = "ApiSessionError";
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

/** A `Retry-After` in whole seconds, as the API sends it, in milliseconds. */
function retryAfterMsOf(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  return header !== null && /^\d+$/.test(header)
    ? Number(header) * 1000
    : undefined;
}

type CacheEntry = { promise: Promise<ApiSession>; expiresAt?: number };

/**
 * Opens and caches sessions of `kind`, and builds clients that send them.
 * A client opens a new session and retries once on a 401, and only then.
 */
export function createApiSessions({ baseUrl, kind }: ApiSessionsOptions) {
  const cache = new Map<Address, CacheEntry>();

  let anonymous: ApiClient | undefined;

  async function requestSession({
    identity,
    address,
  }: ApiSessionParams): Promise<ApiSession> {
    const idToken = await identity.getIdToken();
    anonymous ??= createApiClient({ baseUrl });
    const request = [
      { address },
      { headers: { authorization: `Bearer ${idToken}` } },
    ] as const;
    const { route, errors } = SESSION_ENDPOINTS[kind];
    const { data, error, response, status } = await anonymous.auth[route].post(
      ...request,
    );

    if (error) {
      if (!response) {
        throw new ApiSessionError("Couldn't reach the API", {
          cause: error.value,
        });
      }

      // Only a status this endpoint declares carries one of its codes: a
      // proxy's 502 or 404 doesn't.
      const code =
        errors.includes(error.status) && "error" in error.value
          ? error.value.error
          : undefined;
      const retryAfterMs = retryAfterMsOf(response);
      throw new ApiSessionError(
        `The API refused the session (${status}${code ? `, ${code}` : ""})`,
        {
          status,
          code,
          ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        },
      );
    }

    const expiresAt = data ? Date.parse(data.expiresAt) : Number.NaN;
    if (!data?.token || Number.isNaN(expiresAt)) {
      throw new ApiSessionError("Unexpected session response from the API", {
        status,
      });
    }
    return { token: data.token, expiresAt };
  }

  async function openSession(params: ApiSessionParams): Promise<ApiSession> {
    try {
      return await requestSession(params);
    } catch (error) {
      if (error instanceof ApiSessionError) throw error;
      throw new ApiSessionError("Couldn't open the API session", {
        cause: error,
      });
    }
  }

  function getApiSession(params: ApiSessionParams): Promise<ApiSession> {
    const cached = cache.get(params.address);
    if (
      cached &&
      (cached.expiresAt === undefined ||
        Date.now() < cached.expiresAt - SESSION_REFRESH_MARGIN_MS)
    ) {
      return cached.promise;
    }

    const entry: CacheEntry = { promise: openSession(params) };
    cache.set(params.address, entry);
    entry.promise.then(
      (session) => {
        entry.expiresAt = session.expiresAt;
      },
      () => {
        if (cache.get(params.address) === entry) cache.delete(params.address);
      },
    );
    return entry.promise;
  }

  async function invalidate(address: Address, token: string) {
    const cached = cache.get(address);
    if (!cached) return;
    const session = await cached.promise.catch(() => undefined);
    if (session?.token === token && cache.get(address) === cached) {
      cache.delete(address);
    }
  }

  function apiClient(params: ApiSessionParams): ApiClient {
    async function send(input: string | URL | Request, init?: RequestInit) {
      const session = await getApiSession(params);
      const headers = new Headers(init?.headers);
      headers.set("authorization", `Bearer ${session.token}`);
      const response = await fetch(input, { ...init, headers });
      return { session, response };
    }

    return createApiClient({
      baseUrl,
      fetcher: async (input, init) => {
        const first = await send(input, init);
        if (first.response.status !== 401) return first.response;
        await invalidate(params.address, first.session.token);
        return (await send(input, init)).response;
      },
    });
  }

  return { getApiSession, apiClient };
}
