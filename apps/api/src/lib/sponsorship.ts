import {
  type Address,
  getCompiledTransactionMessageDecoder,
  type Transaction,
} from "@solana/kit";

import type { Token } from "@repo/payments/config";

/** The rule a transaction broke; one name per rule. */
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
  payer: Address;
  token: Pick<Token, "programAddress">;
}

const FEE_PAYER_INDEX = 0;
const PAYER_INDEX = 1;

/**
 * Why the API may sign this transaction as fee payer, or the first rule it
 * breaks. The fee payer key has authority over nothing but its SOL, and this
 * is the guard that keeps it that way even if `buildPaymentTransaction`
 * changes: the transaction must be a v0 message with exactly two signers
 * (fee payer, then payer), the fee payer in no instruction, and a single
 * instruction of the token program.
 *
 * Pure: it only reads the compiled bytes, with no network or signing.
 */
export function findSponsoringProblem(
  transaction: Transaction,
  { feePayer, payer, token }: SponsoringExpectation,
): SponsoringProblem | null {
  let message;
  try {
    message = getCompiledTransactionMessageDecoder().decode(
      transaction.messageBytes,
    );
  } catch {
    return "undecodable";
  }

  // Legacy can't carry lookups and v1 lays out instructions differently:
  // neither is something `buildPaymentTransaction` produces.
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
    message.staticAccounts[PAYER_INDEX] !== payer ||
    signatureKeys.length !== 2 ||
    !signatureKeys.includes(feePayer) ||
    !signatureKeys.includes(payer)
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
