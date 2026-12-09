import {
  type Address,
  assertIsTransactionWithinSizeLimit,
  blockhash,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  isTransactionModifyingSigner,
  isTransactionPartialSigner,
  type ReadonlyUint8Array,
  type TransactionSigner,
  verifySignature,
} from "@solana/kit";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import type { TransferRequest } from "@repo/payments/solana-pay";
import {
  buildPaymentTransaction,
  type PaymentTransaction,
} from "@repo/payments/transfer";

export interface PaymentTransactionResponse {
  transaction: string;
  lastValidBlockHeight: string;
}

/** A transaction that isn't the payment the student confirmed: never signed. */
export class UnexpectedPaymentTransactionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "UnexpectedPaymentTransactionError";
  }
}

function bytesEqual(a: ReadonlyUint8Array, b: ReadonlyUint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/** A block height is a u64 on-chain. */
const MAX_U64 = 2n ** 64n - 1n;

function decode(response: PaymentTransactionResponse) {
  try {
    const transaction = getTransactionDecoder().decode(
      getBase64Encoder().encode(response.transaction),
    );
    const { lifetimeToken, staticAccounts } =
      getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
    const feePayer = staticAccounts[0];
    if (feePayer === undefined) throw new Error("No fee payer");
    if (
      !/^[0-9]{1,20}$/.test(response.lastValidBlockHeight) ||
      BigInt(response.lastValidBlockHeight) > MAX_U64
    ) {
      throw new Error("Invalid lastValidBlockHeight");
    }
    return {
      transaction,
      feePayer,
      lifetime: {
        blockhash: blockhash(lifetimeToken),
        lastValidBlockHeight: BigInt(response.lastValidBlockHeight),
      },
    };
  } catch (cause) {
    throw new UnexpectedPaymentTransactionError(
      "Can't read the API's transaction",
      { cause },
    );
  }
}

/**
 * The payment to sign, once the API's transaction is checked to be exactly
 * `authority` paying `request`: the wallet builds the same payment with the API's
 * fee payer and blockhash and compares the bytes. Web3Auth signs without
 * asking, so this is the check of what gets signed. Anything else throws
 * `UnexpectedPaymentTransactionError`.
 *
 * The fee payer is whoever the API chose, never `authority` (the student pays no
 * fees), and it has already signed: its signature must be valid and the
 * authority's the only one missing. So the API's transaction is returned as is,
 * with its blockhash and last valid block height (the confirmation gives up
 * there, or after `CONFIRMATION_TIMEOUT_MS`): changing the blockhash would void the fee payer's signature. The
 * signers are the message's (Kit's decoder keys `signatures` by them), and
 * the message is the one the wallet built: the fee payer and the authority.
 */
export async function checkPaymentTransaction(
  response: PaymentTransactionResponse,
  { request, authority }: { request: TransferRequest; authority: Address },
): Promise<PaymentTransaction> {
  const api = decode(response);
  if (api.feePayer === authority) {
    throw new UnexpectedPaymentTransactionError(
      "The student can't be the fee payer",
    );
  }
  const expected = await buildPaymentTransaction({
    request,
    feePayer: api.feePayer,
    authority,
    token: PAYMENT_TOKEN,
    lifetime: api.lifetime,
  });
  if (!bytesEqual(api.transaction.messageBytes, expected.messageBytes)) {
    throw new UnexpectedPaymentTransactionError(
      "The API's transaction isn't the payment of this charge",
    );
  }

  const feePayerSignature = api.transaction.signatures[api.feePayer];
  if (
    !feePayerSignature ||
    api.transaction.signatures[authority] !== null ||
    !(await verifySignature(
      await getPublicKeyFromAddress(api.feePayer),
      feePayerSignature,
      api.transaction.messageBytes,
    ))
  ) {
    throw new UnexpectedPaymentTransactionError(
      "The API's transaction isn't signed by its fee payer alone",
    );
  }
  return { ...api.transaction, lifetimeConstraint: api.lifetime };
}

/**
 * `transaction` signed by `signer`, as is: a wallet that changes what it
 * signs (`modifyAndSignTransactions`) is rejected, since the student
 * confirmed this payment and no other.
 */
export async function signPaymentTransaction(
  signer: TransactionSigner,
  transaction: PaymentTransaction,
): Promise<PaymentTransaction> {
  assertIsTransactionWithinSizeLimit(transaction);
  if (isTransactionModifyingSigner(signer)) {
    const [signed] = await signer.modifyAndSignTransactions([transaction]);
    if (
      signed === undefined ||
      !bytesEqual(signed.messageBytes, transaction.messageBytes)
    ) {
      throw new UnexpectedPaymentTransactionError(
        "The wallet changed the transaction while signing it",
      );
    }
    // Only the student's signature: the wallet's copy of the others (null,
    // say) must not replace the fee payer's, already checked.
    return Object.freeze({
      ...transaction,
      signatures: Object.freeze({
        ...transaction.signatures,
        [signer.address]: signed.signatures[signer.address] ?? null,
      }),
    });
  }
  if (isTransactionPartialSigner(signer)) {
    const [signatures] = await signer.signTransactions([transaction]);
    return Object.freeze({
      ...transaction,
      signatures: Object.freeze({ ...transaction.signatures, ...signatures }),
    });
  }
  throw new TypeError(
    "This wallet can't sign a transaction without sending it",
  );
}
