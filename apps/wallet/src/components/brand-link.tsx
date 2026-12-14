import { Link } from "@tanstack/react-router";

/** The wordmark, which always leads home. */
export function BrandLink() {
  return (
    <Link
      to="/"
      className="rounded-sm text-2xl font-bold tracking-tight text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      Uallet
    </Link>
  );
}
