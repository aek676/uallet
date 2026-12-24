import type { Address } from "@solana/kit";

import { chargeStatusAt } from "#/lib/charge-status";
import type {
  ChargesRepository,
  StoredCharge,
} from "#/routes/charges/repository";

/**
 * The repository in memory, for the routes' unit tests. The contract in
 * `repository-contract.ts` runs against it and against Postgres, so it can't
 * drift from the real one.
 */
/** Sorts as the list does: newest first, then by reference, descending. */
function newestFirst(a: StoredCharge, b: StoredCharge): number {
  const byDate = b.created_at.getTime() - a.created_at.getTime();
  if (byDate !== 0) return byDate;
  if (a.reference === b.reference) return 0;
  return a.reference < b.reference ? 1 : -1;
}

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

    list({ merchant, from, status, before, now, limit }) {
      const cursor = before === undefined ? undefined : owned(before, merchant);
      if (before !== undefined && cursor === undefined) {
        return Promise.resolve([]);
      }
      return Promise.resolve(
        [...rows.values()]
          .filter(
            (charge) =>
              charge.merchant === merchant &&
              charge.created_at >= from &&
              (status === undefined ||
                chargeStatusAt(charge, now) === status) &&
              (cursor === undefined || newestFirst(cursor, charge) < 0),
          )
          .toSorted(newestFirst)
          .slice(0, limit)
          .map((charge) => structuredClone(charge)),
      );
    },

    totals({ merchant, from, mint }) {
      const paid = [...rows.values()].filter(
        (charge) =>
          charge.merchant === merchant &&
          charge.status === "paid" &&
          charge.mint === mint &&
          charge.created_at >= from,
      );
      return Promise.resolve({
        received: paid.reduce((sum, charge) => sum + charge.amount, 0n),
        payments: paid.length,
      });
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
