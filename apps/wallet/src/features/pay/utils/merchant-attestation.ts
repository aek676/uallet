import { type Address, fetchEncodedAccount } from "@solana/kit";

import {
  getMerchantAttestationAddress,
  type Merchant,
  type MerchantRegistration,
  readMerchantAttestation,
} from "@repo/payments/merchant-registry";

/** The wallet's RPC, or a fake in tests: what `fetchEncodedAccount` needs. */
export type AccountRpc = Parameters<typeof fetchEncodedAccount>[0];

type MerchantNotRegistered = Extract<
  MerchantRegistration,
  { registered: false }
>;

/**
 * What the chain says about `merchant`: its attestation and the name in it,
 * whether it has none the registry accepts, or whether the RPC couldn't
 * answer.
 */
export type MerchantRead =
  | { status: "registered"; merchant: Merchant }
  | { status: "not-registered"; reason: MerchantNotRegistered["reason"] }
  | { status: "unavailable"; cause: unknown };

/**
 * Reads `merchant`'s attestation from the wallet's own RPC, never rejecting:
 * a failed request is `unavailable`, not an unregistered merchant. It has no
 * cache, so each confirmation reads the chain again.
 */
export async function readMerchantOnChain(
  rpc: AccountRpc,
  merchant: Address,
  abortSignal?: AbortSignal,
): Promise<MerchantRead> {
  try {
    const attestation = await getMerchantAttestationAddress(merchant);
    const account = await fetchEncodedAccount(rpc, attestation, {
      commitment: "confirmed",
      ...(abortSignal === undefined ? {} : { abortSignal }),
    });
    const registration = readMerchantAttestation(account, { merchant });
    return registration.registered
      ? {
          status: "registered",
          merchant: { address: merchant, name: registration.name },
        }
      : { status: "not-registered", reason: registration.reason };
  } catch (cause) {
    return { status: "unavailable", cause };
  }
}
