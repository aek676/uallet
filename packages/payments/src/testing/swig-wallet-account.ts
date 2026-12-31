import {
  type Address,
  getBase64Encoder,
  lamports,
  type MaybeEncodedAccount,
  type ReadonlyUint8Array,
} from "@solana/kit";

import { SWIG_PROGRAM_ADDRESS } from "@repo/payments/swig-payment";

import fixtures from "../fixtures/swig-wallets.json";

/**
 * The `config` account of a passkey wallet, for a fake chain: one Swig's
 * program wrote (`swig-wallets.json`), at this address and with this passkey.
 * `guarded: false` takes the one without a guardian.
 */
export function swigWalletAccount(
  config: Address,
  passkey: ReadonlyUint8Array,
  { guarded = true } = {},
): MaybeEncodedAccount {
  const template = guarded ? fixtures.guarded : fixtures.unguarded;
  const base64 = getBase64Encoder();
  const data = new Uint8Array(base64.encode(template.data));
  const key = new Uint8Array(base64.encode(template.passkey));
  const offset = data.findIndex((_, start) =>
    key.every((byte, index) => data[start + index] === byte),
  );
  if (offset === -1 || passkey.length !== 33) {
    throw new Error("Can't put the passkey in the fixture's account");
  }
  data.set(passkey, offset);
  return {
    exists: true,
    address: config,
    programAddress: SWIG_PROGRAM_ADDRESS,
    data,
    executable: false,
    lamports: lamports(1n),
    space: BigInt(data.length),
  };
}
