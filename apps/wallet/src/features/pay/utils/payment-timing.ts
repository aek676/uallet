import type { Signature } from "@solana/kit";

import type { PaymentTiming } from "#/stores/payment-timings";

export interface PaymentMarks {
  startedAt: number;
  signStartedAt?: number;
  signedAt?: number;
}

function elapsed(from: number, to: number): number {
  return Math.max(0, to - from);
}

export function toPaymentTiming(
  signature: Signature,
  { startedAt, signStartedAt, signedAt }: PaymentMarks,
  confirmedAt: number,
): PaymentTiming | null {
  if (signStartedAt === undefined || signedAt === undefined) return null;

  return {
    signature,
    startedAt,
    prepareMs: elapsed(startedAt, signStartedAt),
    signMs: elapsed(signStartedAt, signedAt),
    confirmMs: elapsed(signedAt, confirmedAt),
  };
}
