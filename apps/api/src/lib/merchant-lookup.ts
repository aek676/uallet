import type { Address } from "@solana/kit";

import {
  MERCHANT_REGISTRY,
  type MerchantRegistry,
} from "@repo/payments/config";
import {
  getMerchantAttestationAddress,
  type Merchant,
  type MerchantRegistration,
  readMerchantAttestation,
} from "@repo/payments/merchant-registry";

import type { FetchAccount } from "#/lib/solana-rpc";

/** How long a lookup is reused: how long a removed merchant keeps access. */
export const MERCHANT_CACHE_TTL_MS = 60_000;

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

export function createMerchantLookup({
  fetchAccount,
  cacheTtlMs = MERCHANT_CACHE_TTL_MS,
  registry = MERCHANT_REGISTRY,
}: MerchantLookupDeps): FindMerchant {
  const cache = new Map<Address, CacheEntry>();
  /** One read per address at a time: a burst of non-fresh lookups shares it. */
  const inFlight = new Map<Address, Promise<MerchantLookup>>();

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
    if (!fresh) {
      const cached = cache.get(address);
      if (cached !== undefined && cached.expiresAt > Date.now()) {
        return cached.result;
      }
      const pending = inFlight.get(address);
      if (pending !== undefined) return pending;
    }

    const lookup = (async () => {
      const { result, validUntil } = await read(address);
      const cacheable =
        result.ok || (result.error === "not_a_merchant" && !fresh);
      if (cacheable) {
        cache.set(address, {
          result,
          expiresAt: Math.min(Date.now() + cacheTtlMs, validUntil ?? Infinity),
        });
      } else if (result.error === "not_a_merchant") {
        cache.delete(address);
      }
      return result;
    })();
    inFlight.set(address, lookup);
    try {
      return await lookup;
    } finally {
      // A fresh read may have replaced this entry meanwhile.
      if (inFlight.get(address) === lookup) inFlight.delete(address);
    }
  };
}
