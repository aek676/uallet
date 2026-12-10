import type { ReactNode } from "react";

import { TopBar } from "@repo/ui/components/top-bar";

import { BrandLink } from "#/components/brand-link";
import { LanguagePicker } from "#/components/language-picker";

/**
 * The screens outside the app (not a merchant, an error, an unknown page):
 * the brand, the language and a card in the middle.
 */
export function CenteredLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <TopBar start={<BrandLink />} end={<LanguagePicker variant="menu" />} />
      <main className="flex flex-1 flex-col p-4 sm:p-6">{children}</main>
    </>
  );
}
