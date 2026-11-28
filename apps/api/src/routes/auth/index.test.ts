import {
  type Address,
  getAddressDecoder,
  type MaybeEncodedAccount,
} from "@solana/kit";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  SignJWT,
} from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { getMerchantAttestationAddress } from "@repo/payments/merchant-registry";
import { merchantAttestationAccount } from "@repo/payments/testing/merchant-attestation";

import { RATE_LIMITS } from "#/config/rate-limits";
import { createMerchantLookup } from "#/lib/merchant-lookup";
import { createRateLimiter, type RateLimit } from "#/lib/rate-limit";
import { createSessionTokens } from "#/lib/session-token";
import type { FetchAccount } from "#/lib/solana-rpc";
import { inOrder, repeat } from "#/lib/testing/in-order";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import { authRoutes, type AuthRoutesDeps } from "#/routes/auth/index";
import { createIdTokenVerifier } from "#/routes/auth/service";

const CLIENT_ID = "test-client-id";
const ISSUER = "web3auth.io";
const KEY_ID = "test-key";

// Two Solana keys of the user, as Web3Auth puts them in `wallets`.
const APP_KEY_HEX = "11".repeat(32);
const THRESHOLD_KEY_HEX = "a2".repeat(32);
const APP_KEY_ADDRESS = solanaAddress(APP_KEY_HEX);
const THRESHOLD_KEY_ADDRESS = solanaAddress(THRESHOLD_KEY_HEX);
const OTHER_ADDRESS = solanaAddress("33".repeat(32));

const WALLETS = [
  { public_key: APP_KEY_HEX, type: "web3auth_app_key", curve: "ed25519" },
  {
    public_key: THRESHOLD_KEY_HEX,
    type: "web3auth_threshold_key",
    curve: "ed25519",
  },
  {
    public_key: `02${"44".repeat(32)}`,
    type: "web3auth_threshold_key",
    curve: "secp256k1",
  },
];

function solanaAddress(hex: string): Address {
  return getAddressDecoder().decode(Uint8Array.from(Buffer.from(hex, "hex")));
}

const signingKeys = await generateKeyPair("ES256", { extractable: true });
const otherKeys = await generateKeyPair("ES256");
const jwks = createLocalJWKSet({
  keys: [
    {
      ...(await exportJWK(signingKeys.publicKey)),
      kid: KEY_ID,
      alg: "ES256",
      use: "sig",
    },
  ],
});

/** The clock in every test (`vi.setSystemTime`). */
const NOW = new Date("2026-11-21T12:00:00Z");

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function seconds(date: Date) {
  return Math.floor(date.getTime() / 1000);
}

/** "Cafetería Central", registered for `APP_KEY_ADDRESS`. */
const APP_KEY_ATTESTATION =
  await getMerchantAttestationAddress(APP_KEY_ADDRESS);
const registeredMerchant = merchantAttestationAccount({
  merchant: APP_KEY_ADDRESS,
  address: APP_KEY_ATTESTATION,
});

/** What the registry holds: by default, `APP_KEY_ADDRESS` is a merchant. */
function registryFake(account: MaybeEncodedAccount = registeredMerchant) {
  return vi.fn<FetchAccount>((address) =>
    Promise.resolve(
      address === account.address ? account : { exists: false, address },
    ),
  );
}

type Limits = Partial<Record<keyof AuthRoutesDeps["limits"], RateLimit>>;

/**
 * The feature as `src/app.ts` builds it, signing sessions with `key` (a new
 * one by default), reading the registry through `fetchAccount`, and with its
 * own rate limiters (`RATE_LIMITS`, or `limits`).
 */
function makeApp(
  fetchAccount: FetchAccount = registryFake(),
  key = crypto.getRandomValues(new Uint8Array(32)),
  limits: Limits = {},
) {
  const limiter = (name: keyof AuthRoutesDeps["limits"]) =>
    createRateLimiter(limits[name] ?? RATE_LIMITS[name]);
  return authRoutes({
    verifyIdToken: createIdTokenVerifier({
      jwks,
      audience: CLIENT_ID,
      issuer: ISSUER,
    }),
    sessions: createSessionTokens({ key, kind: "wallet" }),
    merchantSessions: createSessionTokens({ key, kind: "merchant" }),
    findMerchant: createMerchantLookup({ fetchAccount }),
    limits: {
      session: limiter("session"),
      merchantSession: limiter("merchantSession"),
      registryReads: limiter("registryReads"),
    },
  });
}

/** Moves the clock `ms` past `NOW`. */
function after(ms: number) {
  vi.setSystemTime(NOW.getTime() + ms);
}

type IdTokenOptions = {
  claims?: JWTPayload;
  issuer?: string;
  audience?: string;
  expiresAt?: Date;
  key?: CryptoKey;
};

function idToken({
  claims = { wallets: WALLETS },
  issuer = ISSUER,
  audience = CLIENT_ID,
  expiresAt = new Date(NOW.getTime() + 60 * 60 * 1000),
  key = signingKeys.privateKey,
}: IdTokenOptions = {}) {
  return new SignJWT({
    email: "student@ual.es",
    name: "A Student",
    ...claims,
  })
    .setProtectedHeader({ alg: "ES256", kid: KEY_ID })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(seconds(NOW) - 60)
    .setExpirationTime(seconds(expiresAt))
    .sign(key);
}

function postSession(
  app: ReturnType<typeof makeApp>,
  {
    authorization,
    body,
    path = "/auth/session",
  }: { authorization?: string | undefined; body: unknown; path?: string },
) {
  return app.handle(
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const sessionSchema = z.strictObject({
  token: z.string().min(1),
  expiresAt: z.string(),
});

async function openSession(app: ReturnType<typeof makeApp>) {
  const response = await postSession(app, {
    authorization: `Bearer ${await idToken()}`,
    body: { address: APP_KEY_ADDRESS },
  });
  expect(response.status).toBe(200);
  return sessionSchema.parse(await response.json());
}

describe("POST /auth/session", () => {
  it.each([
    ["web3auth_app_key", APP_KEY_ADDRESS],
    ["web3auth_threshold_key", THRESHOLD_KEY_ADDRESS],
  ])("opens a session for the %s address", async (type, address) => {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const app = makeApp(registryFake(), key);

    const response = await postSession(app, {
      authorization: `Bearer ${await idToken()}`,
      body: { address },
    });

    expect(response.status).toBe(200);
    const session = sessionSchema.parse(await response.json());
    expect(session.expiresAt).toBe("2026-11-21T13:00:00.000Z");
    const sessions = createSessionTokens({ key, kind: "wallet" });
    expect(await sessions.verify(session.token)).toBe(address);
    expect(logs.info).toHaveBeenCalledExactlyOnceWith(
      { address, walletType: type },
      "Session created",
    );
  });

  it("never logs the email or the name", async () => {
    await openSession(makeApp());

    const logged = JSON.stringify(logs.info.mock.calls);
    expect(logged).not.toContain("ual.es");
    expect(logged).not.toContain("Student");
  });

  it.each<[string, () => Promise<string>]>([
    ["another audience", () => idToken({ audience: "another-project" })],
    ["another issuer", () => idToken({ issuer: "example.com" })],
    [
      "an expired token",
      () => idToken({ expiresAt: new Date(NOW.getTime() - 1000) }),
    ],
    [
      "a token signed by another key",
      () => idToken({ key: otherKeys.privateKey }),
    ],
    [
      "a token without wallets",
      () => idToken({ claims: { wallets: undefined } }),
    ],
    ["garbage", () => Promise.resolve("not-a-jwt")],
  ])("rejects %s with invalid_token", async (_, makeToken) => {
    const response = await postSession(makeApp(), {
      authorization: `Bearer ${await makeToken()}`,
      body: { address: APP_KEY_ADDRESS },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual({ error: "invalid_token" });
    expect(logs.info).not.toHaveBeenCalled();
  });

  it.each([
    ["no header", undefined],
    ["another scheme", "Basic dXNlcjpwYXNz"],
    ["an empty bearer", "Bearer "],
    ["a bearer with spaces", "Bearer a b"],
  ])("rejects %s with invalid_token", async (_, authorization) => {
    const response = await postSession(makeApp(), {
      authorization,
      body: { address: APP_KEY_ADDRESS },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual({ error: "invalid_token" });
  });

  it("rejects an address that isn't in the token", async () => {
    const response = await postSession(makeApp(), {
      authorization: `Bearer ${await idToken()}`,
      body: { address: OTHER_ADDRESS },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual({ error: "address_mismatch" });
  });

  it("rejects a token without ed25519 keys", async () => {
    const token = await idToken({
      claims: { wallets: WALLETS.filter((w) => w.curve !== "ed25519") },
    });

    const response = await postSession(makeApp(), {
      authorization: `Bearer ${token}`,
      body: { address: APP_KEY_ADDRESS },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toStrictEqual({ error: "no_solana_key" });
  });

  it.each([
    ["no address", {}],
    ["an address that isn't a Solana address", { address: "0x1234" }],
    ["a body that isn't JSON", "{"],
  ])("rejects %s with 400", async (_, body) => {
    const response = await postSession(makeApp(), {
      authorization: `Bearer ${await idToken()}`,
      body,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toStrictEqual({ error: "invalid_body" });
  });
});

function postMerchantSession(
  app: ReturnType<typeof makeApp>,
  options: { authorization?: string | undefined; body: unknown },
) {
  return postSession(app, { ...options, path: "/auth/merchant-session" });
}

async function openMerchantSession(app: ReturnType<typeof makeApp>) {
  const response = await postMerchantSession(app, {
    authorization: `Bearer ${await idToken()}`,
    body: { address: APP_KEY_ADDRESS },
  });
  expect(response.status).toBe(200);
  return sessionSchema.parse(await response.json());
}

describe("POST /auth/merchant-session", () => {
  it("opens a 12-hour session for a registered merchant, and logs it", async () => {
    const response = await postMerchantSession(makeApp(), {
      authorization: `Bearer ${await idToken()}`,
      body: { address: APP_KEY_ADDRESS },
    });

    expect(response.status).toBe(200);
    const session = sessionSchema.parse(await response.json());
    expect(session.expiresAt).toBe("2026-11-22T00:00:00.000Z");
    expect(logs.info).toHaveBeenCalledExactlyOnceWith(
      {
        address: APP_KEY_ADDRESS,
        walletType: "web3auth_app_key",
        name: "Cafetería Central",
      },
      "Merchant session created",
    );
  });

  it("reads the merchant's attestation from the registry", async () => {
    const fetchAccount = registryFake();
    await openMerchantSession(makeApp(fetchAccount));
    expect(fetchAccount).toHaveBeenCalledExactlyOnceWith(APP_KEY_ATTESTATION);
  });

  it("opens a merchant session, not a wallet one", async () => {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const { token } = await openMerchantSession(makeApp(registryFake(), key));

    const merchant = createSessionTokens({ key, kind: "merchant" });
    const wallet = createSessionTokens({ key, kind: "wallet" });
    expect(await merchant.verify(token)).toBe(APP_KEY_ADDRESS);
    expect(await wallet.verify(token)).toBeUndefined();
  });

  it("refuses an address without an attestation, and logs why", async () => {
    const response = await postMerchantSession(
      makeApp(registryFake({ exists: false, address: APP_KEY_ATTESTATION })),
      {
        authorization: `Bearer ${await idToken()}`,
        body: { address: APP_KEY_ADDRESS },
      },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toStrictEqual({ error: "not_a_merchant" });
    expect(logs.info).toHaveBeenCalledExactlyOnceWith(
      { address: APP_KEY_ADDRESS, reason: "missing" },
      "Not a merchant",
    );
  });

  it("refuses the user's other address, which isn't the registered one", async () => {
    const response = await postMerchantSession(makeApp(), {
      authorization: `Bearer ${await idToken()}`,
      body: { address: THRESHOLD_KEY_ADDRESS },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toStrictEqual({ error: "not_a_merchant" });
  });

  it("lets a merchant registered a moment ago in at once", async () => {
    const fetchAccount = registryFake({
      exists: false,
      address: APP_KEY_ATTESTATION,
    });
    const app = makeApp(fetchAccount);
    const request = async () =>
      postMerchantSession(app, {
        authorization: `Bearer ${await idToken()}`,
        body: { address: APP_KEY_ADDRESS },
      });

    expect((await request()).status).toBe(403);
    fetchAccount.mockResolvedValue(registeredMerchant);
    expect((await request()).status).toBe(200);
  });

  it("answers 503 when it can't read the registry", async () => {
    const cause = new Error("RPC down");
    const response = await postMerchantSession(
      makeApp(() => Promise.reject(cause)),
      {
        authorization: `Bearer ${await idToken()}`,
        body: { address: APP_KEY_ADDRESS },
      },
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toStrictEqual({ error: "rpc_unavailable" });
    expect(logs.warn).toHaveBeenCalledWith(
      { address: APP_KEY_ADDRESS, err: cause },
      "Couldn't read the merchant registry",
    );
  });

  it("never logs the email or the person's name", async () => {
    await openMerchantSession(makeApp());

    const logged = JSON.stringify(logs.info.mock.calls);
    expect(logged).not.toContain("ual.es");
    expect(logged).not.toContain("Student");
  });

  it.each<[string, () => Promise<string | undefined>, unknown, string]>([
    [
      "an identity token of another project",
      async () => `Bearer ${await idToken({ audience: "another-project" })}`,
      { address: APP_KEY_ADDRESS },
      "invalid_token",
    ],
    [
      "an expired identity token",
      async () =>
        `Bearer ${await idToken({ expiresAt: new Date(NOW.getTime() - 1000) })}`,
      { address: APP_KEY_ADDRESS },
      "invalid_token",
    ],
    [
      "no identity token",
      () => Promise.resolve(undefined),
      { address: APP_KEY_ADDRESS },
      "invalid_token",
    ],
    [
      "an address that isn't in the token",
      async () => `Bearer ${await idToken()}`,
      { address: OTHER_ADDRESS },
      "address_mismatch",
    ],
    [
      "a token without ed25519 keys",
      async () =>
        `Bearer ${await idToken({
          claims: { wallets: WALLETS.filter((w) => w.curve !== "ed25519") },
        })}`,
      { address: APP_KEY_ADDRESS },
      "no_solana_key",
    ],
    [
      "an address that isn't a Solana address",
      async () => `Bearer ${await idToken()}`,
      { address: "0x1234" },
      "invalid_body",
    ],
  ])(
    "rejects %s before reading the registry",
    async (_, authorization, body, error) => {
      const fetchAccount = registryFake();
      const response = await postMerchantSession(makeApp(fetchAccount), {
        authorization: await authorization(),
        body,
      });

      expect(response.status).toBe(error === "invalid_body" ? 400 : 401);
      expect(await response.json()).toStrictEqual({ error });
      expect(fetchAccount).not.toHaveBeenCalled();
    },
  );
});

/** The statuses of `calls`, made one after another. */
async function statuses(calls: (() => Promise<Response>)[]) {
  return (await inOrder(calls)).map((response) => response.status);
}

/** A verified merchant-session call for the user's address that isn't one. */
async function asStudent(app: ReturnType<typeof makeApp>) {
  return postMerchantSession(app, {
    authorization: `Bearer ${await idToken()}`,
    body: { address: THRESHOLD_KEY_ADDRESS },
  });
}

describe("POST /auth/merchant-session rate limits", () => {
  const { burst } = RATE_LIMITS.merchantSession;

  it("refuses repeated calls from one address before reading the registry", async () => {
    const fetchAccount = registryFake();
    const app = makeApp(fetchAccount);

    expect(await statuses(repeat(burst, () => asStudent(app)))).toEqual(
      Array.from({ length: burst }, () => 403),
    );
    const response = await asStudent(app);

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("10");
    expect(await response.json()).toStrictEqual({ error: "rate_limited" });
    expect(fetchAccount).toHaveBeenCalledTimes(burst);
  });

  it("lets one more call through every 10 s", async () => {
    const app = makeApp();
    await inOrder(repeat(burst, () => asStudent(app)));

    after(9_999);
    expect((await asStudent(app)).status).toBe(429);
    after(10_000);
    expect(await statuses(repeat(2, () => asStudent(app)))).toEqual([403, 429]);
  });

  it("logs the address and the limit, without the token", async () => {
    const app = makeApp();
    const token = await idToken();
    await inOrder(
      repeat(burst + 1, () =>
        postMerchantSession(app, {
          authorization: `Bearer ${token}`,
          body: { address: THRESHOLD_KEY_ADDRESS },
        }),
      ),
    );

    expect(logs.warn).toHaveBeenCalledExactlyOnceWith(
      {
        address: THRESHOLD_KEY_ADDRESS,
        limit: "merchant_session",
        retryAfter: 10,
      },
      "Rate limited",
    );
    expect(JSON.stringify(logs.warn.mock.calls)).not.toContain(token);
  });

  it("spends nothing on calls it can't verify", async () => {
    const fetchAccount = registryFake();
    const app = makeApp(fetchAccount);
    // The token proves the user's other key, not the merchant's address.
    const otherKeyOnly = await idToken({
      claims: { wallets: WALLETS.filter((w) => w.type !== "web3auth_app_key") },
    });
    const unverified = [
      { authorization: "Bearer not-a-jwt", body: { address: APP_KEY_ADDRESS } },
      { authorization: undefined, body: { address: APP_KEY_ADDRESS } },
      {
        authorization: `Bearer ${otherKeyOnly}`,
        body: { address: APP_KEY_ADDRESS },
      },
      { authorization: `Bearer ${await idToken()}`, body: { address: "0x1" } },
    ];

    const refused = await statuses(
      unverified.flatMap((call) =>
        repeat(burst, () => postMerchantSession(app, call)),
      ),
    );
    expect(new Set(refused)).toEqual(new Set([400, 401]));

    await inOrder(repeat(burst, () => openMerchantSession(app)));
    expect(fetchAccount).toHaveBeenCalledTimes(burst);
  });

  it("limits each address apart", async () => {
    const app = makeApp();
    expect(await statuses(repeat(burst + 1, () => asStudent(app)))).toContain(
      429,
    );

    await openMerchantSession(app);
  });

  it("caps the registry reads of all addresses together", async () => {
    const fetchAccount = registryFake();
    const app = makeApp(fetchAccount, undefined, {
      registryReads: { burst: 1, refillMs: 1_000 },
    });
    expect((await asStudent(app)).status).toBe(403);

    const response = await postMerchantSession(app, {
      authorization: `Bearer ${await idToken()}`,
      body: { address: APP_KEY_ADDRESS },
    });

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1");
    expect(await response.json()).toStrictEqual({ error: "rate_limited" });
    expect(fetchAccount).toHaveBeenCalledTimes(1);
    expect(logs.warn).toHaveBeenCalledExactlyOnceWith(
      { address: APP_KEY_ADDRESS, limit: "registry_reads", retryAfter: 1 },
      "Rate limited",
    );
  });

  it("never limits a merchant's normal logins", async () => {
    const app = makeApp();
    // Login, a few reloads, a retry on a 401, then a second device and its
    // retry: seconds after each other, then 30 s later.
    const times = [0, 0, 1_000, 2_000, 3_000, 4_000, 4_000, 30_000, 30_000];
    await inOrder(
      times.map((ms) => () => {
        after(ms);
        return openMerchantSession(app);
      }),
    );
    expect(logs.warn).not.toHaveBeenCalled();
  });
});

/** A wallet-session call for `APP_KEY_ADDRESS` with the identity `token`. */
function asUser(app: ReturnType<typeof makeApp>, token: string) {
  return postSession(app, {
    authorization: `Bearer ${token}`,
    body: { address: APP_KEY_ADDRESS },
  });
}

describe("POST /auth/session rate limits", () => {
  const { burst } = RATE_LIMITS.session;

  it("refuses repeated calls from one address, and logs it", async () => {
    const app = makeApp();
    const token = await idToken();

    expect(await statuses(repeat(burst, () => asUser(app, token)))).toEqual(
      Array.from({ length: burst }, () => 200),
    );
    const response = await asUser(app, token);

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("3");
    expect(await response.json()).toStrictEqual({ error: "rate_limited" });
    expect(logs.warn).toHaveBeenCalledExactlyOnceWith(
      { address: APP_KEY_ADDRESS, limit: "session", retryAfter: 3 },
      "Rate limited",
    );
    expect(JSON.stringify(logs.warn.mock.calls)).not.toContain(token);

    after(3_000);
    expect(await statuses(repeat(2, () => asUser(app, token)))).toEqual([
      200, 429,
    ]);
  });

  it("spends nothing on calls it can't verify", async () => {
    const app = makeApp();
    const otherKeyOnly = await idToken({
      claims: { wallets: WALLETS.filter((w) => w.type !== "web3auth_app_key") },
    });
    const refused = await statuses(
      [
        {
          authorization: "Bearer not-a-jwt",
          body: { address: APP_KEY_ADDRESS },
        },
        {
          authorization: `Bearer ${otherKeyOnly}`,
          body: { address: APP_KEY_ADDRESS },
        },
      ].flatMap((call) => repeat(burst, () => postSession(app, call))),
    );
    expect(new Set(refused)).toEqual(new Set([401]));

    await inOrder(repeat(burst, () => openSession(app)));
  });

  it("limits each address apart", async () => {
    const app = makeApp();
    const token = await idToken();
    await inOrder(repeat(burst + 1, () => asUser(app, token)));

    const response = await postSession(app, {
      authorization: `Bearer ${token}`,
      body: { address: THRESHOLD_KEY_ADDRESS },
    });
    expect(response.status).toBe(200);
  });

  it("is apart from the merchant-session limit of the same address", async () => {
    const app = makeApp();
    await inOrder(
      repeat(RATE_LIMITS.merchantSession.burst + 1, () => asStudent(app)),
    );

    const response = await postSession(app, {
      authorization: `Bearer ${await idToken()}`,
      body: { address: THRESHOLD_KEY_ADDRESS },
    });
    expect(response.status).toBe(200);
  });

  it("never limits a student's normal logins", async () => {
    const app = makeApp();
    // Login, a burst of reloads, a retry on a 401, a second device, then a
    // reload every few seconds for a minute.
    const times = [
      0,
      0,
      1_000,
      2_000,
      3_000,
      4_000,
      5_000,
      5_000,
      10_000,
      ...Array.from({ length: 12 }, (_, i) => 15_000 + i * 4_000),
    ];
    await inOrder(
      times.map((ms) => () => {
        after(ms);
        return openSession(app);
      }),
    );
    expect(logs.warn).not.toHaveBeenCalled();
  });
});
