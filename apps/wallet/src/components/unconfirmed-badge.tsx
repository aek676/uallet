import { Badge } from "@repo/ui/components/badge";

import { m } from "#/paraglide/messages.js";

/** A payment whose outcome we don't know: it may or may not have landed. */
export function UnconfirmedBadge() {
  return <Badge variant="warning">{m.wallet_payment_unconfirmed()}</Badge>;
}
