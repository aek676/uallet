/**
 * Sessions with the API: an app trades the user's identity token for a
 * session of ours, keeps it in memory per address and sends it as bearer.
 */
import type { Address } from "@solana/kit";

import { createApiClient, type ApiClient } from "./client";

/**
 * Where the user's identity token comes from: the embedded wallet's login
 * today (Web3Auth), whatever proves the user's address later.
 */
export type IdTokenSource = {
  getIdToken(): Promise<string>;
};

export type ApiSessionParams = { identity: IdTokenSource; address: Address };

/**
 * The kind of session the API opens, and so the endpoint that opens it:
 * `wallet` (`POST /auth/session`) or `merchant` (`POST
 * /auth/merchant-session`, only for a registered merchant).
 */
export type SessionKind = "wallet" | "merchant";

/** The statuses each session endpoint declares, with an error code. */
const DECLARED_ERRORS: Record<SessionKind, readonly number[]> = {
  wallet: [400, 401],
  merchant: [400, 401, 403, 503],
};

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

type SessionPost =
  | ApiClient["auth"]["session"]["post"]
  | ApiClient["auth"]["merchant-session"]["post"];
type SessionFailure = NonNullable<Awaited<ReturnType<SessionPost>>["error"]>;

export type ApiSessionErrorCode = Extract<
  SessionFailure["value"],
  { error: string }
>["error"];

export class ApiSessionError extends Error {
  readonly status: number | undefined;
  readonly code: ApiSessionErrorCode | undefined;

  constructor(
    message: string,
    {
      status,
      code,
      cause,
    }: { status?: number; code?: ApiSessionErrorCode; cause?: unknown } = {},
  ) {
    super(message, { cause });
    this.name = "ApiSessionError";
    this.status = status;
    this.code = code;
  }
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
    const { data, error, response, status } =
      kind === "wallet"
        ? await anonymous.auth.session.post(...request)
        : await anonymous.auth["merchant-session"].post(...request);

    if (error) {
      if (!response) {
        throw new ApiSessionError("Couldn't reach the API", {
          cause: error.value,
        });
      }

      // Only a status this endpoint declares carries one of its codes: a
      // proxy's 502 or 404 doesn't.
      const code =
        DECLARED_ERRORS[kind].includes(error.status) && "error" in error.value
          ? error.value.error
          : undefined;
      throw new ApiSessionError(
        `The API refused the session (${status}${code ? `, ${code}` : ""})`,
        { status, code },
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
