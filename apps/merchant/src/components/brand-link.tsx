import { Link } from "@tanstack/react-router";

import { m } from "#/paraglide/messages.js";

/** "Uallet for merchants": leads to a new charge. */
export function BrandLink() {
  return (
    <Link
      to="/"
      className="rounded-md text-lg font-semibold tracking-tight text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {m.merchant_brand()}
    </Link>
  );
}
