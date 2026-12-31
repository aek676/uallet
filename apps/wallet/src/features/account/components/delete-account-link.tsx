import { Link } from "@tanstack/react-router";

import { Button } from "@repo/ui/components/button";

import { m } from "#/paraglide/messages.js";

/** Discreet: the way to a screen that can't be undone. */
export function DeleteAccountLink() {
  return (
    <Button
      variant="link"
      size="lg"
      className="mx-auto -mt-4 text-muted-foreground underline"
      nativeButton={false}
      render={<Link to="/delete-account" />}
    >
      {m.wallet_delete_account()}
    </Button>
  );
}
