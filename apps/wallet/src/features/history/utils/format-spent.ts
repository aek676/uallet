import { PAYMENT_TOKEN } from "@repo/payments/config";

import { formatEuros } from "#/lib/format";

/** `"−3,50 €"`: what a payment took from the balance (base units as a string). */
export function formatSpent(amount: string): string {
  return `−${formatEuros(BigInt(amount), PAYMENT_TOKEN.decimals)}`;
}
