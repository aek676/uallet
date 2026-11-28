import type { Address } from "@solana/kit";

import {
  MERCHANT_REGISTRY,
  type MerchantRegistry,
} from "@repo/payments/config";
import {
  getMerchantAttestationAddress,
  type MerchantRegistration,
  readMerchantAttestation,
} from "@repo/payments/merchant-registry";

import type { FetchAccount } from "#/lib/solana-rpc";

/** How long a lookup is reused: how long a removed merchant keeps access. */
export const MERCHANT_CACHE_TTL_MS = 60_000;

export type Merchant = { address: Address; name: string };

export type NotAMerchantReason = Extract<
  MerchantRegistration,
  { registered: false }
>["reason"];

export type MerchantLookup =
  | { ok: true; merchant: Merchant }
  | { ok: false; error: "not_a_merchant"; reason: NotAMerchantReason }
  | { ok: false; error: "rpc_unavailable"; cause: unknown };

export type FindMerchant = (
  address: Address,
  options?: { fresh?: boolean },
) => Promise<MerchantLookup>;

export type MerchantLookupDeps = {
  fetchAccount: FetchAccount;
  cacheTtlMs?: number;
  registry?: MerchantRegistry;
};

type CacheEntry = { result: MerchantLookup; expiresAt: number };

/**
 * Whether `address` is a registered merchant, read from its attestation in
 * the on-chain registry (`readMerchantAttestation`), and its name.
 *
 * Answers are reused for `cacheTtlMs` (never past the attestation's own
 * expiry), so routes don't read the chain on every request; RPC failures
 * never are. `fresh: true` always reads the chain, so opening a session sees
 * a merchant registered a second ago, and it only caches a registered
 * merchant, so callers can't grow the cache with addresses that aren't one.
 */
export function createMerchantLookup({
  fetchAccount,
  cacheTtlMs = MERCHANT_CACHE_TTL_MS,
  registry = MERCHANT_REGISTRY,
}: MerchantLookupDeps): FindMerchant {
  const cache = new Map<Address, CacheEntry>();

  async function read(
    address: Address,
  ): Promise<{ result: MerchantLookup; validUntil?: number }> {
    const attestation = await getMerchantAttestationAddress(address, registry);
    let account: Awaited<ReturnType<FetchAccount>>;
    try {
      account = await fetchAccount(attestation);
    } catch (cause) {
      return { result: { ok: false, error: "rpc_unavailable", cause } };
    }
    const registration = readMerchantAttestation(account, {
      merchant: address,
      registry,
    });
    if (!registration.registered) {
      return {
        result: {
          ok: false,
          error: "not_a_merchant",
          reason: registration.reason,
        },
      };
    }
    return {
      result: { ok: true, merchant: { address, name: registration.name } },
      ...(registration.expiresAt === null
        ? {}
        : { validUntil: registration.expiresAt.getTime() }),
    };
  }

  return async (address, { fresh = false } = {}) => {
    const now = Date.now();
    if (!fresh) {
      const cached = cache.get(address);
      if (cached !== undefined && cached.expiresAt > now) return cached.result;
    }

    const { result, validUntil } = await read(address);
    const cacheable =
      result.ok || (result.error === "not_a_merchant" && !fresh);
    if (cacheable) {
      cache.set(address, {
        result,
        expiresAt: Math.min(now + cacheTtlMs, validUntil ?? Infinity),
      });
    } else if (result.error === "not_a_merchant") {
      // A fresh read saw it removed: don't let the cache say otherwise.
      cache.delete(address);
    }
    return result;
  };
}
