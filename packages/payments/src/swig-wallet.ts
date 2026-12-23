import {
  type Address,
  getAddressEncoder,
  type MaybeEncodedAccount,
  type ReadonlyUint8Array,
} from "@solana/kit";
import {
  Actions,
  Ed25519Authority,
  Secp256r1Authority,
  Swig,
} from "@swig-wallet/lib";

import { GUARDIAN } from "./config";
import {
  PASSKEY_ROLE_ID,
  SWIG_PROGRAM_ADDRESS,
  type SwigWallet,
} from "./swig-payment";

/** The role of the university: added right after the passkey's. */
export const GUARDIAN_ROLE_ID = 1;

/**
 * All the guardian can do: replace the passkey's key and its own, without
 * changing what either role is allowed to.
 */
export function getGuardianActions(): Actions {
  return Actions.set()
    .replaceAuthority({ roleId: PASSKEY_ROLE_ID })
    .replaceAuthority({ roleId: GUARDIAN_ROLE_ID })
    .get();
}

function bytesEqual(a: ReadonlyUint8Array, b: ReadonlyUint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function isGuardedBy(swig: Swig, guardian: Address): boolean {
  const role = swig.findRoleById(GUARDIAN_ROLE_ID);
  if (role === null || !(role.authority instanceof Ed25519Authority)) {
    return false;
  }
  const expected = getGuardianActions();
  return (
    bytesEqual(role.authority.data, getAddressEncoder().encode(guardian)) &&
    role.actions.count === expected.count &&
    bytesEqual(role.actions.bytes(), expected.bytes())
  );
}

/**
 * The passkey wallet in a `config` account, or `null` if there's none. Throws
 * if it's a Swig account whose first role isn't a passkey. `guarded` tells
 * whether `guardian` can recover it, with that and nothing more.
 */
export function readSwigWallet(
  account: MaybeEncodedAccount,
  { guardian = GUARDIAN }: { guardian?: Address } = {},
): (SwigWallet & { guarded: boolean }) | null {
  if (!account.exists || account.programAddress !== SWIG_PROGRAM_ADDRESS) {
    return null;
  }
  const swig = Swig.fromRawAccountData(
    account.address,
    new Uint8Array(account.data),
  );
  const authority = swig.findRoleById(PASSKEY_ROLE_ID)?.authority;
  if (!(authority instanceof Secp256r1Authority)) {
    throw new Error(`No passkey in the Swig wallet ${account.address}`);
  }
  return {
    config: account.address,
    passkey: authority.publicKeyBytes,
    // The SDK's `odometer()` is the next counter to sign, not the last one.
    counter: authority.odometer() - 1,
    guarded: isGuardedBy(swig, guardian),
  };
}
