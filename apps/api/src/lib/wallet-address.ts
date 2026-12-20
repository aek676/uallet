import { createHmac } from "node:crypto";

import type { Address } from "@solana/kit";

import {
  getSwigConfigAddress,
  getSwigWalletAddress,
} from "@repo/payments/swig-payment";

export type AccountWallet = {
  /** The Swig id the wallet is created with: 32 bytes. */
  id: Uint8Array;
  /** The account that holds its roles. */
  config: Address;
  /** Its address: the owner of its token accounts. */
  address: Address;
};

/**
 * Works out an account's wallet, which is never stored: its Swig id is
 * `HMAC-SHA256(secret, number ‖ walletNumber)`, with the account number's 16
 * bytes and the wallet number as a big-endian `u32`. Never change those bytes
 * or the secret: every address would change.
 */
export type WalletAddresses = (
  accountNumber: string,
  walletNumber: number,
) => Promise<AccountWallet>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createWalletAddresses(secret: Uint8Array): WalletAddresses {
  if (secret.byteLength !== 32) {
    throw new RangeError(
      `The wallet secret must be 32 bytes, got ${secret.byteLength}`,
    );
  }

  return async (accountNumber, walletNumber) => {
    if (!UUID.test(accountNumber)) {
      throw new TypeError(
        `An account number is a lowercase UUID, got ${accountNumber}`,
      );
    }
    if (
      !Number.isInteger(walletNumber) ||
      walletNumber < 1 ||
      walletNumber > 0xff_ff_ff_ff
    ) {
      throw new RangeError(
        `A wallet number is a positive u32, got ${walletNumber}`,
      );
    }
    const wallet = Buffer.alloc(4);
    wallet.writeUInt32BE(walletNumber);
    const id = new Uint8Array(
      createHmac("sha256", secret)
        .update(Buffer.from(accountNumber.replaceAll("-", ""), "hex"))
        .update(wallet)
        .digest(),
    );
    const config = await getSwigConfigAddress(id);
    return { id, config, address: await getSwigWalletAddress(config) };
  };
}
