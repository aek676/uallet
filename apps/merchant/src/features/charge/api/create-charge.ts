import type { Address } from "@solana/kit";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { addressSchema } from "@repo/payments/schemas";

import { useMerchantApi } from "#/hooks/use-merchant-access";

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

/** Creates a charge with the merchant's session. It resolves even on failure: read `ok`. */
export function useCreateCharge() {
  const api = useMerchantApi();
  return useMutation({
    mutationFn: (input: CreateStoredChargeInput) =>
      createStoredCharge(api, input),
  });
}
