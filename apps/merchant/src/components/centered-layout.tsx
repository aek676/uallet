import type { ReactNode } from "react";

import { BrandLink } from "#/components/brand-link";
import { LanguagePicker } from "#/components/language-picker";

/**
 * The screens outside the app (not a merchant, an error, an unknown page):
 * the brand, the language and a card in the middle.
 */
export function CenteredLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="flex h-16 items-center justify-between border-b bg-card px-4 sm:px-6">
        <BrandLink />
        <LanguagePicker variant="menu" />
      </header>
      <main className="flex flex-1 flex-col p-4 sm:p-6">{children}</main>
    </>
  );
}
