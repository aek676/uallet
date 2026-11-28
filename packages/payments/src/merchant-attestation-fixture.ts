// Test helper: only test files import it (here and in other workspaces, as
// `@repo/payments/merchant-attestation-fixture`).
import {
  getAttestationEncoder,
  SOLANA_ATTESTATION_SERVICE_PROGRAM_ADDRESS,
} from "@solana/attestation";
import {
  type Address,
  address,
  lamports,
  type MaybeEncodedAccount,
} from "@solana/kit";

import { MERCHANT_REGISTRY, type MerchantRegistry } from "./config";
import { encodeMerchantAttestationData } from "./merchant-registry";

const SYSTEM_PROGRAM = address("11111111111111111111111111111111");

export type ExistingAccount = Extract<MaybeEncodedAccount, { exists: true }>;

export interface MerchantAttestationOptions {
  merchant: Address;
  /** Where the account was fetched. */
  address: Address;
  registry?: MerchantRegistry;
  /** Encoded as the schema's one `String` field. Ignored if `data` is set. */
  name?: string;
  // Raw fields, to build invalid attestations.
  discriminator?: number;
  nonce?: Address;
  credential?: Address;
  schema?: Address;
  data?: Uint8Array;
  /** Unix seconds; 0 never expires. */
  expiry?: bigint;
  tokenAccount?: Address;
  /** The account's owner: SAS unless testing another program's account. */
  owner?: Address;
}

/** An account as the RPC returns it for a merchant's attestation. */
export function merchantAttestationAccount({
  merchant,
  address: accountAddress,
  registry = MERCHANT_REGISTRY,
  name = "Cafetería Central",
  discriminator = 2,
  nonce = merchant,
  credential = registry.credential,
  schema = registry.schema,
  data = encodeMerchantAttestationData(name),
  expiry = 0n,
  tokenAccount = SYSTEM_PROGRAM,
  owner = SOLANA_ATTESTATION_SERVICE_PROGRAM_ADDRESS,
}: MerchantAttestationOptions): ExistingAccount {
  const encoded = new Uint8Array(
    getAttestationEncoder().encode({
      discriminator,
      nonce,
      credential,
      schema,
      data,
      signer: registry.authority,
      expiry,
      tokenAccount,
    }),
  );
  return {
    exists: true,
    address: accountAddress,
    data: encoded,
    executable: false,
    lamports: lamports(2_000_000n),
    programAddress: owner,
    space: BigInt(encoded.length),
  };
}
