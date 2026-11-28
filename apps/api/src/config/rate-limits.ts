import type { RateLimit } from "#/lib/rate-limit";

/**
 * How often each route may run its expensive work (`#/lib/rate-limit`): up
 * to `burst` calls at once, then one every `refillMs`. Keyed by a verified
 * address unless noted. Per process: they reset on restart.
 */
export const RATE_LIMITS = {
  /**
   * `POST /auth/session`, per address. It calls no RPC (a signature check
   * and a signature), so it's looser than the merchant one: the wallet also
   * keeps its session only in memory and opens one on every reload, plus a
   * retry on a 401 and the renewal.
   */
  session: { burst: 20, refillMs: 3_000 },
  /**
   * `POST /auth/merchant-session`, per address: one fresh registry read
   * each. The merchant app keeps its session only in memory, so every page
   * reload opens one, plus a retry on a 401 and the renewal. A merchant with
   * several devices, or a session-key rotation, logs in a few times at once.
   */
  merchantSession: { burst: 10, refillMs: 10_000 },
  /**
   * The same route's registry reads, all addresses together (key
   * `"registry"`): what many accounts may cost the RPC between them, at most
   * ~30 `getAccountInfo` per 10 s.
   */
  registryReads: { burst: 20, refillMs: 1_000 },
  /**
   * `POST /pay`, per account: one `getLatestBlockhash` each. The wallet asks
   * once per payment try, and a student pays a few times a day: the burst
   * covers a few payments in a row and their retries.
   */
  pay: { burst: 10, refillMs: 6_000 },
} as const satisfies Record<string, RateLimit>;
