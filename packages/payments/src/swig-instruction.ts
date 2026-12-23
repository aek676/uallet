import {
  AccountRole,
  type Address,
  address,
  type Instruction,
  isSignerRole,
  isWritableRole,
} from "@solana/kit";
import { SolAccountMeta, SolInstruction, SolPublicKey } from "@swig-wallet/lib";

// Swig's SDK uses Kit 2, whose types don't match ours: every instruction that
// goes in or out of it is converted here.

export function toSwigInstruction({
  programAddress,
  accounts = [],
  data = new Uint8Array(),
}: Instruction): SolInstruction {
  return new SolInstruction({
    program: new SolPublicKey(programAddress),
    accounts: accounts.map((account) =>
      SolAccountMeta.from({
        pubkey: new SolPublicKey(account.address),
        isSigner: isSignerRole(account.role),
        isWritable: isWritableRole(account.role),
      }),
    ),
    data: new Uint8Array(data),
  });
}

/**
 * Throws if the instruction asks for a signature that isn't `payer`'s, or for
 * any when there's no `payer`: a payment has no signer but the fee payer, which
 * is in none of its instructions.
 */
export function fromSwigInstruction(
  { program, accounts, data }: SolInstruction,
  { payer }: { payer?: Address } = {},
): Instruction {
  return {
    programAddress: address(program.toBase58()),
    accounts: accounts.map(({ publicKey, signer, writable }) => {
      const account = address(publicKey.toBase58());
      if (signer) {
        if (account !== payer) {
          throw new Error(
            `Unexpected signer in a Swig instruction: ${account}`,
          );
        }
        return {
          address: account,
          role: writable
            ? AccountRole.WRITABLE_SIGNER
            : AccountRole.READONLY_SIGNER,
        };
      }
      return {
        address: account,
        role: writable ? AccountRole.WRITABLE : AccountRole.READONLY,
      };
    }),
    data,
  };
}
