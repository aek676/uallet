import {
  assertIsTransactionWithinSizeLimit,
  createKeyPairSignerFromBytes,
  type TransactionPartialSigner,
} from "@solana/kit";

import type { PaymentTransaction } from "@repo/payments/transfer";

/**
 * Signs payments as their fee payer. Injected, so a KMS signer (#54) can
 * replace the keypair. Its key has authority only over its own SOL.
 */
export type FeePayer = TransactionPartialSigner;

export function createKeypairFeePayer(bytes: Uint8Array): Promise<FeePayer> {
  return createKeyPairSignerFromBytes(bytes);
}

export async function signAsFeePayer(
  feePayer: FeePayer,
  transaction: PaymentTransaction,
): Promise<PaymentTransaction> {
  assertIsTransactionWithinSizeLimit(transaction);
  const [signatures] = await feePayer.signTransactions([transaction]);
  if (signatures?.[feePayer.address] === undefined) {
    throw new Error("The fee payer didn't sign the transaction");
  }
  return Object.freeze({
    ...transaction,
    signatures: Object.freeze({ ...transaction.signatures, ...signatures }),
  });
}
