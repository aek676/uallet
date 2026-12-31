import {
  assertIsTransactionWithinSizeLimit,
  createKeyPairSignerFromBytes,
  type Transaction,
  type TransactionPartialSigner,
  type TransactionWithinSizeLimit,
  type TransactionWithLifetime,
} from "@solana/kit";

/**
 * Signs transactions as their fee payer. Injected, so a KMS signer (#54) can
 * replace the keypair. Its key has authority only over its own SOL.
 */
export type FeePayer = TransactionPartialSigner;

export function createKeypairFeePayer(bytes: Uint8Array): Promise<FeePayer> {
  return createKeyPairSignerFromBytes(bytes);
}

/** The size limit checked is the version's: 4096 bytes for v1. */
export async function signAsFeePayer<
  T extends Transaction & TransactionWithLifetime,
>(feePayer: FeePayer, transaction: T): Promise<T & TransactionWithinSizeLimit> {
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
