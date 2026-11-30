import type { Address } from "@solana/kit";

/**
 * The merchant the app charges for: the logged-in account, with the name of
 * its attestation in the merchant registry.
 */
export interface Merchant {
  address: Address;
  name: string;
}
