import { Link } from "@tanstack/react-router";
import { CircleUserRoundIcon } from "lucide-react";

import { buttonVariants } from "@repo/ui/components/button";
import { TopBar } from "@repo/ui/components/top-bar";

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
    <TopBar
      className="sticky top-0 z-10 hidden md:grid"
      start={<BrandLink />}
      center={<MerchantName />}
      end={
        <>
          <LanguagePicker variant="menu" />
          <Link
            to="/settings"
            aria-label={m.merchant_settings()}
            className={buttonVariants({ variant: "ghost", size: "icon-lg" })}
          >
            <CircleUserRoundIcon className="size-6" />
          </Link>
        </>
      }
    />
  );
}
