import { toBaseUnits } from "./amount";
import { PAYMENT_TOKEN } from "./config";

/**
 * What a charge may ask for, shared by the merchant app's form and the API,
 * which stores charges. No texts: each one maps the problems to its own.
 */

/** At most €100 per charge, so a typo can't become a big charge. */
export const MAX_CHARGE_EUROS = "100";

/** Charges are in cents: no fractions of a cent. */
export const CHARGE_DECIMALS = 2;

/** `MAX_CHARGE_EUROS` in base units of `PAYMENT_TOKEN`. */
export const MAX_CHARGE_UNITS = toBaseUnits(
  MAX_CHARGE_EUROS,
  PAYMENT_TOKEN.decimals,
);

/** The concept goes in the Solana Pay `message`: longer text makes a denser QR. */
export const MAX_CONCEPT_LENGTH = 60;

export type ChargeAmountProblem =
  | "not-positive"
  | "too-many-decimals"
  | "too-large";

/** Why `units` (base units of `PAYMENT_TOKEN`) can't be charged, or `null`. */
export function findChargeAmountProblem(
  units: bigint,
): ChargeAmountProblem | null {
  if (units <= 0n) return "not-positive";
  const cent = 10n ** BigInt(PAYMENT_TOKEN.decimals - CHARGE_DECIMALS);
  if (units % cent !== 0n) return "too-many-decimals";
  if (units > MAX_CHARGE_UNITS) return "too-large";
  return null;
}

/** The concept as stored: trimmed, and none when blank. */
export function normalizeConcept(concept?: string): string | undefined {
  const trimmed = concept?.trim();
  return trimmed === "" ? undefined : trimmed;
}

export type ConceptProblem = "too-long";

/** Why a normalized concept can't be used, or `null`. */
export function findConceptProblem(concept: string): ConceptProblem | null {
  return concept.length > MAX_CONCEPT_LENGTH ? "too-long" : null;
}
