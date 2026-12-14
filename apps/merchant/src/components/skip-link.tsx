import { buttonVariants } from "@repo/ui/components/button";

import { m } from "#/paraglide/messages.js";

export function SkipLink({ target }: { target: string }) {
  return (
    <a
      href={`#${target}`}
      onClick={(event) => {
        event.preventDefault();
        document.getElementById(target)?.focus();
      }}
      className={buttonVariants({
        variant: "outline",
        className:
          "fixed top-3 left-3 z-50 -translate-y-24 focus:translate-y-0",
      })}
    >
      {m.merchant_skip_to_content()}
    </a>
  );
}
