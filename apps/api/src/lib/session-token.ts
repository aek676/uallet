import { type Address, isAddress } from "@solana/kit";

import {
  createSignedTokens,
  type SignedToken,
  type SignedTokens,
} from "#/lib/signed-token";

const SESSION_KINDS = {
  wallet: { audience: "uallet-wallet", ttlSeconds: 60 * 60 },
  merchant: { audience: "uallet-merchant", ttlSeconds: 12 * 60 * 60 },
} as const;

export type SessionKind = keyof typeof SESSION_KINDS;

export type Session = SignedToken;

export type SessionTokensOptions<Kind extends SessionKind> = {
  key: Uint8Array;
  kind: Kind;
};

export type SessionTokens<Kind extends SessionKind = SessionKind> =
  SignedTokens<Address> & { readonly kind: Kind };

export function createSessionTokens<Kind extends SessionKind>({
  key,
  kind,
}: SessionTokensOptions<Kind>): SessionTokens<Kind> {
  return {
    kind,
    ...createSignedTokens({
      key,
      ...SESSION_KINDS[kind],
      isSubject: isAddress,
    }),
  };
}
