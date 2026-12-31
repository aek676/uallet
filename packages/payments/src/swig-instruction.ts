import { type Address, type Instruction, isSignerRole } from "@solana/kit";
import { SolInstruction } from "@swig-wallet/lib";

// Swig's SDK uses Kit 2, whose types don't match ours: every instruction that
// goes in or out of it is converted here.

export function toSwigInstruction({
  programAddress,
  accounts = [],
  data = new Uint8Array(),
}: Instruction): SolInstruction {
  return SolInstruction.from({ programAddress, accounts: [...accounts], data });
}

/**
 * Throws if the instruction asks for a signature that isn't `payer`'s, or for
 * any when there's no `payer`: a payment has no signer but the fee payer, which
 * is in none of its instructions.
 */
export function fromSwigInstruction(
  instruction: SolInstruction,
  { payer }: { payer?: Address } = {},
): Instruction {
  const converted: Instruction = instruction.toKitInstruction();
  for (const { address, role } of converted.accounts ?? []) {
    if (isSignerRole(role) && address !== payer) {
      throw new Error(`Unexpected signer in a Swig instruction: ${address}`);
    }
  }
  return converted;
}
