import type { Address, Signature } from "@solana/kit";

import type { Merchant } from "@repo/payments/merchant-registry";
import type { TransferRequest } from "@repo/payments/solana-pay";

import type { StoredCharge } from "#/features/charge/api/charge-schemas";

/** A charge as the merchant app shows it: the API's record, to pay and watch. */
/** A payment the API recorded for a charge. */
export interface RecordedPayment {
  signature: Signature;
  /** In ms since the epoch. */
  paidAt: number;
}

export interface Charge {
  reference: Address;
  request: TransferRequest;
  link: string;
  expiresAt: Date;
}

/**
 * The charge as the QR shows and the watcher pays it: the recipient and label
 * are the logged-in merchant's (its address and attested name); the amount,
 * token, reference and concept come from the API's record.
 */
export function toScreenCharge(
  record: StoredCharge,
  merchant: Merchant,
): Charge {
  return {
    reference: record.reference,
    link: record.link,
    expiresAt: new Date(record.expiresAt),
    request: {
      recipient: merchant.address,
      amount: BigInt(record.amount),
      splToken: record.mint,
      reference: [record.reference],
      label: merchant.name,
      ...(record.concept === undefined ? {} : { message: record.concept }),
    },
  };
}
