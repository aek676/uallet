import type { Signature } from "@solana/kit";
import { z } from "zod";

import { createSampleStore } from "@repo/payments/sample-store";
import { signatureSchema } from "@repo/payments/schemas";

import { m } from "#/paraglide/messages.js";

const VIAS = ["notification", "look-back"] as const;

/**
 * What announced the transaction first: the subscription (the fast path) or
 * looking back, when the notification is late or never arrives.
 */
export type DetectionVia = (typeof VIAS)[number];

export interface ChargeTiming {
  signature: Signature;
  via: DetectionVia;
  noticedAt: number;
  validateMs: number;
}

export const VIA_LABELS: Record<DetectionVia, () => string> = {
  notification: m.merchant_via_notification,
  "look-back": m.merchant_via_look_back,
};

export function toChargeTiming(
  payment: Omit<ChargeTiming, "validateMs"> & { detectedAt: number },
): ChargeTiming {
  return {
    signature: payment.signature,
    via: payment.via,
    noticedAt: payment.noticedAt,
    validateMs: Math.max(0, payment.detectedAt - payment.noticedAt),
  };
}

const chargeTimingSchema = z.object({
  signature: signatureSchema,
  via: z.enum(VIAS),
  noticedAt: z.number().positive(),
  validateMs: z.number().nonnegative(),
});

export const chargeTimings = createSampleStore<ChargeTiming>({
  key: "uallet:merchant:charge-timings:v1",
  limit: 50,
  parse: (value) => chargeTimingSchema.safeParse(value).data ?? null,
});
