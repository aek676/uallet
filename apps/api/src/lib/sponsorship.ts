import {
  type Address,
  getCompiledTransactionMessageDecoder,
  type Transaction,
} from "@solana/kit";

import type { Token } from "@repo/payments/config";

export type SponsoringProblem =
  | "undecodable"
  | "unsupported_version"
  | "address_lookup_tables"
  | "wrong_fee_payer"
  | "unexpected_signers"
  | "fee_payer_in_instruction"
  | "unexpected_instructions"
  | "unexpected_program";

export interface SponsoringExpectation {
  feePayer: Address;
  authority: Address;
  token: Pick<Token, "programAddress">;
}

const FEE_PAYER_INDEX = 0;
const AUTHORITY_INDEX = 1;

export function findSponsoringProblem(
  transaction: Transaction,
  { feePayer, authority, token }: SponsoringExpectation,
): SponsoringProblem | null {
  let message;
  try {
    message = getCompiledTransactionMessageDecoder().decode(
      transaction.messageBytes,
    );
  } catch {
    return "undecodable";
  }

  if (message.version !== 0) {
    return "unsupported_version";
  }
  if (message.addressTableLookups && message.addressTableLookups.length > 0) {
    return "address_lookup_tables";
  }
  if (message.staticAccounts[FEE_PAYER_INDEX] !== feePayer) {
    return "wrong_fee_payer";
  }

  const signatureKeys = Object.keys(transaction.signatures);
  if (
    message.header.numSignerAccounts !== 2 ||
    message.staticAccounts[AUTHORITY_INDEX] !== authority ||
    signatureKeys.length !== 2 ||
    !signatureKeys.includes(feePayer) ||
    !signatureKeys.includes(authority)
  ) {
    return "unexpected_signers";
  }

  const usesFeePayer = message.instructions.some(
    (instruction) =>
      instruction.programAddressIndex === FEE_PAYER_INDEX ||
      (instruction.accountIndices?.includes(FEE_PAYER_INDEX) ?? false),
  );
  if (usesFeePayer) {
    return "fee_payer_in_instruction";
  }

  if (message.instructions.length !== 1) {
    return "unexpected_instructions";
  }
  const everyInstructionIsTheToken = message.instructions.every(
    (instruction) =>
      message.staticAccounts[instruction.programAddressIndex] ===
      token.programAddress,
  );
  if (!everyInstructionIsTheToken) {
    return "unexpected_program";
  }

  return null;
}
