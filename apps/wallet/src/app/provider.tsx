import { ClientProvider } from "@solana/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { Toaster } from "@repo/ui/components/sonner";

import { ENV } from "#/config/env";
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

  const app = <ClientProvider client={solanaClient}>{children}</ClientProvider>;

  return (
    <>
      <QueryClientProvider client={queryClient}>
        {/* The passkey wallet uses nothing of the embedded one. */}
        {ENV.passkeyWallet ? (
          app
        ) : (
          <EmbeddedWalletProvider>{app}</EmbeddedWalletProvider>
        )}
      </QueryClientProvider>
      <Toaster />
    </>
  );
}
