import { ClientProvider } from "@solana/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { Toaster } from "@repo/ui/components/sonner";
import { ThemeProvider } from "@repo/ui/components/theme-provider";

import { EmbeddedWalletProvider } from "#/lib/embedded-wallet";
import { queryConfig } from "#/lib/query-client.js";
import { solanaClient } from "#/lib/solana-client";

type AppProviderProps = {
  children: ReactNode;
};

export function AppProvider({ children }: AppProviderProps) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: queryConfig }),
  );

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <EmbeddedWalletProvider>
          <ClientProvider client={solanaClient}>{children}</ClientProvider>
        </EmbeddedWalletProvider>
      </QueryClientProvider>
      <Toaster />
    </ThemeProvider>
  );
}
