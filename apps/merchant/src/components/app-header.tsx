import { Link } from "@tanstack/react-router";
import { CircleUserRoundIcon } from "lucide-react";

import { buttonVariants } from "@repo/ui/components/button";

import { BrandLink } from "#/components/brand-link";
import { LanguagePicker } from "#/components/language-picker";
import { MerchantName } from "#/components/merchant-name";
import { m } from "#/paraglide/messages.js";

/**
 * The brand, the merchant and the language: tablets and up. Phones show the
 * merchant beside each screen's title instead.
 */
export function AppHeader() {
  return (
    <header className="sticky top-0 z-10 hidden h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b bg-card px-6 md:grid">
      <div className="justify-self-start">
        <BrandLink />
      </div>
      <MerchantName />
      <div className="flex items-center gap-1 justify-self-end">
        <LanguagePicker variant="menu" />
        <Link
          to="/settings"
          aria-label={m.merchant_settings()}
          className={buttonVariants({ variant: "ghost", size: "icon-lg" })}
        >
          <CircleUserRoundIcon className="size-6" />
        </Link>
      </div>
    </header>
  );
}
