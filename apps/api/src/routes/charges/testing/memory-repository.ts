import type { Address } from "@solana/kit";

import type {
  ChargesRepository,
  StoredCharge,
} from "#/routes/charges/repository";

/**
 * The repository in memory, for the routes' unit tests. The contract in
 * `repository-contract.ts` runs against it and against Postgres, so it can't
 * drift from the real one.
 */
export function createMemoryChargesRepository(): ChargesRepository {
  const rows = new Map<Address, StoredCharge>();
  const owned = (reference: Address, merchant: Address) => {
    const charge = rows.get(reference);
    return charge?.merchant === merchant ? charge : undefined;
  };

  return {
    insert(charge) {
      if (rows.has(charge.reference)) {
        return Promise.reject(
          new Error(`Duplicate charge reference ${charge.reference}`),
        );
      }
      rows.set(charge.reference, {
        ...charge,
        status: "pending",
        paid_signature: null,
        paid_at: null,
      });
      return Promise.resolve();
    },

    find(reference, merchant) {
      const charge = owned(reference, merchant);
      return Promise.resolve(charge && { ...charge });
    },

    findByReference(reference) {
      const charge = rows.get(reference);
      return Promise.resolve(charge && { ...charge });
    },

    cancel(reference, merchant, now) {
      const charge = owned(reference, merchant);
      if (charge?.status !== "pending" || charge.expires_at <= now) {
        return Promise.resolve(undefined);
      }
      const cancelled = { ...charge, status: "cancelled" as const };
      rows.set(reference, cancelled);
      return Promise.resolve({ ...cancelled });
    },

    markPaid(reference, paidSignature, paidAt) {
      const charge = rows.get(reference);
      if (charge === undefined || charge.status === "paid") {
        return Promise.resolve(undefined);
      }
      const spent = [...rows.values()].some(
        (other) =>
          other.status === "paid" &&
          other.paid_signature === paidSignature &&
          other.merchant === charge.merchant &&
          other.mint === charge.mint,
      );
      if (spent) return Promise.resolve("pays_another_charge");
      const paid = {
        ...charge,
        status: "paid" as const,
        paid_signature: paidSignature,
        paid_at: paidAt,
      };
      rows.set(reference, paid);
      return Promise.resolve({ ...paid });
    },
  };
}
