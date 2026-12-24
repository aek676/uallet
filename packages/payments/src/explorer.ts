import type { Address, Signature } from "@solana/kit";

import { SOLANA_NETWORK } from "./config";

/** The transaction in the Solana Explorer, on `SOLANA_NETWORK`. */
export function getExplorerTransactionUrl(signature: Signature): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=${SOLANA_NETWORK.cluster}`;
}

/** The account in the Solana Explorer, on `SOLANA_NETWORK`. */
export function getExplorerAddressUrl(address: Address): string {
  return `https://explorer.solana.com/address/${address}?cluster=${SOLANA_NETWORK.cluster}`;
}
