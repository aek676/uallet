import { ClientProvider } from "@solana/react";
import type { ReactNode } from "react";

import { Toaster } from "@repo/ui/components/sonner";
import { ThemeProvider } from "@repo/ui/components/theme-provider";

import { MerchantAccessProvider } from "#/hooks/use-merchant-access";
import { EmbeddedWalletProvider } from "#/lib/embedded-wallet";
import { solanaClient } from "#/lib/solana-client";

export function AppProvider({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <EmbeddedWalletProvider>
        <MerchantAccessProvider>
          <ClientProvider client={solanaClient}>{children}</ClientProvider>
        </MerchantAccessProvider>
      </EmbeddedWalletProvider>
      <Toaster />
    </ThemeProvider>
  );
}
