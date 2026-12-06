import type { Address, Signature } from "@solana/kit";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import type { Merchant } from "@repo/payments/merchant-registry";
import { addressSchema, signatureSchema } from "@repo/payments/schemas";
import type { TransferRequest } from "@repo/payments/solana-pay";

/** A charge as the merchant app shows it: the API's record, to pay and watch. */
export interface Charge {
  reference: Address;
  request: TransferRequest;
  link: string;
  expiresAt: Date;
}

const statusSchema = z.enum(["pending", "paid", "cancelled", "expired"]);

const amountSchema = z.string().regex(/^[0-9]{1,18}$/);

/**
 * `GET /charges/:reference`, as untrusted data: the API or a proxy may answer
 * anything.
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

const createdChargeSchema = z.object({
  reference: addressSchema,
  link: z.string(),
  expiresAt: z.iso.datetime(),
});

const errorBodySchema = z.object({ error: z.string() });

function errorCode(value: unknown): string | undefined {
  const parsed = errorBodySchema.safeParse(value);
  return parsed.success ? parsed.data.error : undefined;
}

export type CreateStoredChargeInput = {
  amount: bigint;
  concept?: string;
};

export type CreateStoredChargeResult =
  | { ok: true; reference: Address; link: string; expiresAt: Date }
  | { ok: false; error: "invalid_amount" | "invalid_concept" | "unavailable" };

/**
 * `POST /charges` with the merchant's session: the API makes the reference
 * and stores the charge. Never rejects: the screen turns any failure into one
 * message.
 */
export async function createStoredCharge(
  api: ApiClient,
  { amount, concept }: CreateStoredChargeInput,
): Promise<CreateStoredChargeResult> {
  try {
    const { data, error, response } = await api.charges.post({
      amount: amount.toString(),
      ...(concept === undefined ? {} : { concept }),
    });
    if (error) {
      if (response?.status === 400) {
        const code = errorCode(error.value);
        if (code === "invalid_amount" || code === "invalid_concept") {
          return { ok: false, error: code };
        }
      }
      return { ok: false, error: "unavailable" };
    }

    const parsed = createdChargeSchema.safeParse(data);
    if (!parsed.success) return { ok: false, error: "unavailable" };
    return {
      ok: true,
      reference: parsed.data.reference,
      link: parsed.data.link,
      expiresAt: new Date(parsed.data.expiresAt),
    };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

export type ReadStoredChargeResult =
  | { ok: true; record: StoredCharge }
  | { ok: false; error: "not-found" | "unavailable" };

/**
 * `GET /charges/:reference` with the merchant's session. A charge that isn't
 * this merchant's is a 404, like an unknown one. Never rejects.
 */
export async function readStoredCharge(
  api: ApiClient,
  reference: Address,
  signal?: AbortSignal,
): Promise<ReadStoredChargeResult> {
  try {
    const { data, error, response } = await api
      .charges({ reference })
      .get({ fetch: { signal } });
    if (error) {
      return response?.status === 404
        ? { ok: false, error: "not-found" }
        : { ok: false, error: "unavailable" };
    }

    const parsed = chargeRecordSchema.safeParse(data);
    return parsed.success
      ? { ok: true, record: parsed.data }
      : { ok: false, error: "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

const notCancellableSchema = z.object({
  error: z.literal("charge_not_cancellable"),
  status: statusSchema.exclude(["pending"]),
});

export type CancelStoredChargeResult =
  | { ok: true }
  | {
      ok: false;
      error: "not-cancellable";
      status: "paid" | "cancelled" | "expired";
    }
  | { ok: false; error: "not-found" | "unavailable" };

/**
 * `POST /charges/:reference/cancel` with the merchant's session. A 409 says
 * why it wasn't cancelled: a paid charge stays, so the screen keeps watching
 * it. Never rejects.
 */
export async function cancelStoredCharge(
  api: ApiClient,
  reference: Address,
): Promise<CancelStoredChargeResult> {
  try {
    const { error, response } = await api.charges({ reference }).cancel.post();
    if (error) {
      if (response?.status === 404) {
        return { ok: false, error: "not-found" };
      }
      if (response?.status === 409) {
        const parsed = notCancellableSchema.safeParse(error.value);
        if (parsed.success) {
          return {
            ok: false,
            error: "not-cancellable",
            status: parsed.data.status,
          };
        }
      }
      return { ok: false, error: "unavailable" };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

const paysAnotherChargeSchema = z.object({
  error: z.literal("payment_pays_another_charge"),
});

export type ReportStoredChargePaymentResult =
  | { ok: true; record: StoredCharge }
  | { ok: false; error: "not-found" | "pays-another-charge" | "unavailable" };

/**
 * `POST /charges/:reference/payment` with the merchant's session: asks the API
 * to verify `signature` at `finalized` and mark the charge paid, and answers
 * its record. A charge that isn't this merchant's is a 404, like an unknown
 * one. A 409 `payment_pays_another_charge` says the transaction already paid
 * another charge of this merchant: it isn't this charge's payment. Aborting
 * `signal` ends the request as `unavailable`. Never rejects.
 */
export async function reportStoredChargePayment(
  api: ApiClient,
  reference: Address,
  signature: Signature,
  signal?: AbortSignal,
): Promise<ReportStoredChargePaymentResult> {
  try {
    const { data, error, response } = await api
      .charges({ reference })
      .payment.post({ signature }, { fetch: { signal } });
    if (error) {
      if (response?.status === 404) return { ok: false, error: "not-found" };
      if (
        response?.status === 409 &&
        paysAnotherChargeSchema.safeParse(error.value).success
      ) {
        return { ok: false, error: "pays-another-charge" };
      }
      return { ok: false, error: "unavailable" };
    }

    const parsed = chargeRecordSchema.safeParse(data);
    return parsed.success
      ? { ok: true, record: parsed.data }
      : { ok: false, error: "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

/**
 * The charge as the QR shows and the watcher pays it: the recipient and label
 * are the logged-in merchant's (its address and attested name); the amount,
 * token, reference and concept come from the API's record.
 */
export function toScreenCharge(
  record: StoredCharge,
  merchant: Merchant,
): Charge {
  return {
    reference: record.reference,
    link: record.link,
    expiresAt: new Date(record.expiresAt),
    request: {
      recipient: merchant.address,
      amount: BigInt(record.amount),
      splToken: record.mint,
      reference: [record.reference],
      label: merchant.name,
      ...(record.concept === undefined ? {} : { message: record.concept }),
    },
  };
}
