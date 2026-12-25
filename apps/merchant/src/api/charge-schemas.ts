import { z } from "zod";

import { addressSchema, signatureSchema } from "@repo/payments/schemas";

export const statusSchema = z.enum(["pending", "paid", "cancelled", "expired"]);

export type ChargeStatus = z.infer<typeof statusSchema>;

const amountSchema = z.string().regex(/^[0-9]{1,18}$/);

/**
 * A charge as the API's routes answer it, as untrusted data: the API or a
 * proxy may answer anything.
 */
export const chargeRecordSchema = z.object({
  reference: addressSchema,
  amount: amountSchema,
  mint: addressSchema,
  concept: z.string().optional(),
  status: statusSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  link: z.string(),
  paidSignature: signatureSchema.optional(),
  paidAt: z.iso.datetime().optional(),
});

export type StoredCharge = z.infer<typeof chargeRecordSchema>;
