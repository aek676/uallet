import { address, getBase58Decoder, signature } from "@solana/kit";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";

import type { Charge } from "#/features/charge/utils/charges-api";
import type { DetectedPayment } from "#/features/charge/utils/wait-for-payment";

const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");

const MINUTE_MS = 60_000;

/** A charge of €1.20, open for another ten minutes unless `expiresAt` says so. */
export function createCharge({
  expiresAt = new Date(Date.now() + 10 * MINUTE_MS),
}: { expiresAt?: Date } = {}): Charge {
  const reference = createReference();
  return {
    reference,
    request: {
      recipient: MERCHANT,
      amount: 1_200_000n,
      splToken: PAYMENT_TOKEN.mint,
      reference: [reference],
      label: "Cafetería Central",
      message: "Café con leche",
    },
    link: `solana:${encodeURIComponent(`https://api.test/pay/${reference}`)}`,
    expiresAt,
  };
}

/** A validated payment; each `seed` gives a different signature. */
export function createPayment(seed: number): DetectedPayment {
  return {
    signature: signature(
      getBase58Decoder().decode(new Uint8Array(64).fill(seed)),
    ),
    via: "notification",
    noticedAt: 1_800_000_000_000,
    detectedAt: 1_800_000_000_080,
  };
}
