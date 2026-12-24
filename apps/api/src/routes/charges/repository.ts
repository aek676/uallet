import type { Address, Signature } from "@solana/kit";
import type { Selectable } from "kysely";

import type { chargeStatusAt } from "#/lib/charge-status";
import type { Db } from "#/lib/db/index";
import type { ChargesTable } from "#/lib/db/schema";

/**
 * A charge as stored: its row. Expired is computed from `expires_at`, not
 * stored.
 */
export type StoredCharge = Selectable<ChargesTable>;

/** What a new charge is given: it starts pending and unpaid. */
export type NewCharge = Pick<
  StoredCharge,
  | "reference"
  | "merchant"
  | "amount"
  | "mint"
  | "message"
  | "created_at"
  | "expires_at"
>;

export type ChargesListQuery = {
  merchant: Address;
  /** Only charges created at this instant or later. */
  from: Date;
  /** As `chargeStatusAt` tells it at `now`; any when absent. */
  status?: ReturnType<typeof chargeStatusAt> | undefined;
  /** The last charge already read: only those after it. */
  before?: Address | undefined;
  now: Date;
  limit: number;
};

export type ChargesTotalsQuery = {
  merchant: Address;
  from: Date;
  /** Amounts of different mints can't be added. */
  mint: Address;
};

export type ChargesTotals = { received: bigint; payments: number };

export type ChargesRepository = {
  insert(charge: NewCharge): Promise<void>;
  /** The merchant's charge, or `undefined`: another merchant's isn't found. */
  find(
    reference: Address,
    merchant: Address,
  ): Promise<StoredCharge | undefined>;
  /** The charge, whoever asks for it: the payer isn't the merchant. */
  findByReference(reference: Address): Promise<StoredCharge | undefined>;
  /**
   * The merchant's charges, newest first (`created_at`, then `reference`, both
   * descending), `limit` at most. A `before` that isn't a charge of this
   * merchant gives none.
   */
  list(query: ChargesListQuery): Promise<StoredCharge[]>;
  /**
   * The sum and count of the merchant's paid charges in `mint` created at
   * `from` or later: by `created_at`, not `paid_at`, so they're the totals of
   * the charges `list` gives for the same `from`.
   */
  totals(query: ChargesTotalsQuery): Promise<ChargesTotals>;
  /**
   * Cancels the merchant's charge if it's pending and not expired at `now`, in
   * one statement, so it never overwrites a payment marked at the same time.
   * Only this way round: `markPaid` takes any status, cancelled and expired
   * too, since the chain wins. The cancelled charge, or `undefined` if nothing
   * changed.
   */
  cancel(
    reference: Address,
    merchant: Address,
    now: Date,
  ): Promise<StoredCharge | undefined>;
  /**
   * Marks the charge paid with what was checked on-chain, whatever its status:
   * the chain wins over cancelled and expired, so there's no `expires_at`
   * condition. One statement, conditional on `status <> 'paid'`: the first
   * valid signature wins and it never overwrites a paid charge. The paid
   * charge, or `undefined` if it was already paid (or the reference is
   * unknown).
   *
   * One transfer settles at most one charge per merchant and mint: the unique
   * index `charges_one_charge_per_payment` refuses a signature that already
   * paid another charge of that merchant and mint, in the same statement, so
   * two reports racing can't both win. Retrying the same charge changes
   * nothing: it's already paid, so the update matches no row.
   * `"pays_another_charge"` says the signature paid another charge.
   */
  markPaid(
    reference: Address,
    paidSignature: Signature,
    paidAt: Date,
  ): Promise<StoredCharge | "pays_another_charge" | undefined>;
};

/**
 * Postgres' unique violation on `charges_one_charge_per_payment`, read without
 * `pg`: its error is an object with the SQLSTATE and the constraint's name.
 */
function paysAnotherCharge(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505" &&
    "constraint" in error &&
    error.constraint === "charges_one_charge_per_payment"
  );
}

export function createChargesRepository(db: Db): ChargesRepository {
  return {
    async insert(charge) {
      await db
        .insertInto("charges")
        .values({
          reference: charge.reference,
          merchant: charge.merchant,
          amount: charge.amount,
          mint: charge.mint,
          message: charge.message,
          created_at: charge.created_at,
          expires_at: charge.expires_at,
          status: "pending",
        })
        .execute();
    },

    find(reference, merchant) {
      return db
        .selectFrom("charges")
        .selectAll()
        .where("reference", "=", reference)
        .where("merchant", "=", merchant)
        .executeTakeFirst();
    },

    findByReference(reference) {
      return db
        .selectFrom("charges")
        .selectAll()
        .where("reference", "=", reference)
        .executeTakeFirst();
    },

    list({ merchant, from, status, before, now, limit }) {
      let query = db
        .selectFrom("charges")
        .selectAll()
        .where("merchant", "=", merchant)
        .where("created_at", ">=", from)
        .orderBy("created_at", "desc")
        .orderBy("reference", "desc")
        .limit(limit);
      // `expired` isn't stored: it's a pending row past its expiry.
      if (status === "expired") {
        query = query
          .where("status", "=", "pending")
          .where("expires_at", "<=", now);
      } else if (status === "pending") {
        query = query
          .where("status", "=", "pending")
          .where("expires_at", ">", now);
      } else if (status !== undefined) {
        query = query.where("status", "=", status);
      }
      if (before !== undefined) {
        // Keyset: compared with that row in the same statement. No such row
        // of this merchant compares as NULL, so nothing follows it.
        query = query.where((eb) =>
          eb(
            eb.refTuple("created_at", "reference"),
            "<",
            eb
              .selectFrom("charges")
              .select(["created_at", "reference"])
              .where("reference", "=", before)
              .where("merchant", "=", merchant)
              .$asTuple("created_at", "reference"),
          ),
        );
      }
      return query.execute();
    },

    async totals({ merchant, from, mint }) {
      const row = await db
        .selectFrom("charges")
        .select(({ fn }) => [
          fn.countAll<bigint>().as("payments"),
          // `SUM(int8)` is `numeric`, a string; NULL without rows.
          fn.sum<string | null>("amount").as("received"),
        ])
        .where("merchant", "=", merchant)
        .where("created_at", ">=", from)
        .where("status", "=", "paid")
        .where("mint", "=", mint)
        .executeTakeFirstOrThrow();
      return {
        received: BigInt(row.received ?? 0),
        payments: Number(row.payments),
      };
    },

    cancel(reference, merchant, now) {
      return db
        .updateTable("charges")
        .set({ status: "cancelled" })
        .where("reference", "=", reference)
        .where("merchant", "=", merchant)
        .where("status", "=", "pending")
        .where("expires_at", ">", now)
        .returningAll()
        .executeTakeFirst();
    },

    async markPaid(reference, paidSignature, paidAt) {
      try {
        return await db
          .updateTable("charges")
          .set({
            status: "paid",
            paid_signature: paidSignature,
            paid_at: paidAt,
          })
          .where("reference", "=", reference)
          .where("status", "<>", "paid")
          .returningAll()
          .executeTakeFirst();
      } catch (error) {
        if (paysAnotherCharge(error)) return "pays_another_charge";
        throw error;
      }
    },
  };
}
