import { Badge } from "@repo/ui/components/badge";

import { m } from "#/paraglide/messages.js";

export function UnconfirmedBadge() {
  return <Badge variant="warning">{m.wallet_payment_unconfirmed()}</Badge>;
}

export function NotChargedBadge() {
  return <Badge variant="secondary">{m.wallet_payment_not_charged()}</Badge>;
}
