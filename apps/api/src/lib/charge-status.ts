import type { Selectable } from "kysely";

import type { ChargesTable } from "#/lib/db/schema";

/**
 * The charge's status at `now`: `expired` is computed, a pending charge past
 * its expiry. The merchant's view and the payer's share it, so "expired"
 * means the same on both sides.
 */
export function chargeStatusAt(
  charge: Pick<Selectable<ChargesTable>, "status" | "expires_at">,
  now: Date,
): "pending" | "paid" | "cancelled" | "expired" {
  return charge.status === "pending" && charge.expires_at <= now
    ? "expired"
    : charge.status;
}
