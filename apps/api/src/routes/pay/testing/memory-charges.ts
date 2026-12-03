import type { Address } from "@solana/kit";
import type { Selectable } from "kysely";

import type { ChargesTable } from "#/lib/db/schema";
import type { ChargesByReference } from "#/routes/pay/service";

export type StoredCharge = Selectable<ChargesTable>;

export type MemoryCharges = ChargesByReference & {
  /** The rows, for tests that store or change one. */
  rows: Map<Address, StoredCharge>;
};

/**
 * The charges repository in memory, for the pay routes' unit tests. It lives
 * here, not in `routes/charges/testing`, because a route feature can't import
 * another.
 */
export function createMemoryCharges(
  charges: readonly StoredCharge[] = [],
): MemoryCharges {
  const rows = new Map(charges.map((charge) => [charge.reference, charge]));
  return {
    rows,
    findByReference(reference) {
      const charge = rows.get(reference);
      return Promise.resolve(charge && { ...charge });
    },
  };
}
