import type { Address } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";

import {
  chargeRecordSchema,
  type StoredCharge,
} from "#/features/charge/api/charge-schemas";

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
