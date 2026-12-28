import { jwtVerify, SignJWT } from "jose";

const ISSUER = "uallet-api";

export type SignedToken = { token: string; expiresAt: Date };

export type SignedTokens<Subject extends string> = {
  sign(subject: Subject): Promise<SignedToken>;
  verify(token: string): Promise<Subject | undefined>;
};

export type SignedTokensOptions<Subject extends string> = {
  /** The session key: every kind of token shares it. */
  key: Uint8Array;
  /** One per kind of token, so none passes for another. */
  audience: string;
  ttlSeconds: number;
  isSubject: (value: string) => value is Subject;
};

/** Our own HS256 JWTs. */
export function createSignedTokens<Subject extends string>({
  key,
  audience,
  ttlSeconds,
  isSubject,
}: SignedTokensOptions<Subject>): SignedTokens<Subject> {
  if (key.byteLength < 32) {
    throw new Error("The session key must be at least 32 bytes");
  }

  return {
    async sign(subject) {
      const issuedAt = Math.floor(Date.now() / 1000);
      const expiresAt = issuedAt + ttlSeconds;
      const token = await new SignJWT()
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(subject)
        .setIssuer(ISSUER)
        .setAudience(audience)
        .setIssuedAt(issuedAt)
        .setExpirationTime(expiresAt)
        .sign(key);
      return { token, expiresAt: new Date(expiresAt * 1000) };
    },

    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["HS256"],
          issuer: ISSUER,
          audience,
          requiredClaims: ["sub", "exp"],
        });
        return payload.sub !== undefined && isSubject(payload.sub)
          ? payload.sub
          : undefined;
      } catch {
        return undefined;
      }
    },
  };
}
