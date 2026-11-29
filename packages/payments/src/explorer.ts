import type { Signature } from "@solana/kit";

import { SOLANA_NETWORK } from "./config";

/** The transaction in the Solana Explorer, on `SOLANA_NETWORK`. */
export function getExplorerTransactionUrl(signature: Signature): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=${SOLANA_NETWORK.cluster}`;
}
