import { type Address, isAddress } from "@solana/kit";
import { jwtVerify, SignJWT } from "jose";

const SESSION_ISSUER = "uallet-api";

/**
 * Each kind has its own audience, so a token of one kind never verifies as
 * another even though they share the key.
 */
const SESSION_KINDS = {
  /** The wallet's user (`POST /auth/session`). */
  wallet: { audience: "uallet-wallet", ttlSeconds: 60 * 60 },
  /** A registered merchant (`POST /auth/merchant-session`). */
  merchant: { audience: "uallet-merchant", ttlSeconds: 12 * 60 * 60 },
} as const;

export type SessionKind = keyof typeof SESSION_KINDS;

export type Session = { token: string; expiresAt: Date };

export type SessionTokensOptions<Kind extends SessionKind> = {
  key: Uint8Array;
  kind: Kind;
};

export type SessionTokens<Kind extends SessionKind = SessionKind> = {
  readonly kind: Kind;
  sign(address: Address): Promise<Session>;
  verify(token: string): Promise<Address | undefined>;
};

export function createSessionTokens<Kind extends SessionKind>({
  key,
  kind,
}: SessionTokensOptions<Kind>): SessionTokens<Kind> {
  if (key.byteLength < 32) {
    throw new Error("The session key must be at least 32 bytes");
  }
  const { audience, ttlSeconds } = SESSION_KINDS[kind];

  async function sign(address: Address): Promise<Session> {
    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresAt = issuedAt + ttlSeconds;
    const token = await new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(address)
      .setIssuer(SESSION_ISSUER)
      .setAudience(audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(key);
    return { token, expiresAt: new Date(expiresAt * 1000) };
  }

  async function verify(token: string): Promise<Address | undefined> {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["HS256"],
        issuer: SESSION_ISSUER,
        audience,
        requiredClaims: ["sub", "exp"],
      });
      return payload.sub !== undefined && isAddress(payload.sub)
        ? payload.sub
        : undefined;
    } catch {
      return undefined;
    }
  }

  return { kind, sign, verify };
}
