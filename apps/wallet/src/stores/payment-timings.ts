import type { Signature } from "@solana/kit";
import { z } from "zod";

import { createSampleStore } from "@repo/payments/sample-store";
import { signatureSchema } from "@repo/payments/schemas";

export interface PaymentTiming {
  signature: Signature;
  startedAt: number;
  prepareMs: number;
  signMs: number;
  confirmMs: number;
}

export function totalMs(timing: PaymentTiming): number {
  return timing.prepareMs + timing.signMs + timing.confirmMs;
}

const duration = z.number().nonnegative();

const paymentTimingSchema = z.object({
  signature: signatureSchema,
  startedAt: z.number().positive(),
  prepareMs: duration,
  signMs: duration,
  confirmMs: duration,
});

export const paymentTimings = createSampleStore<PaymentTiming>({
  key: "uallet:wallet:payment-timings:v1",
  limit: 50,
  parse: (value) => paymentTimingSchema.safeParse(value).data ?? null,
});
