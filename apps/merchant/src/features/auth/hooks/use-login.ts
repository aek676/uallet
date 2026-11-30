import { useState } from "react";
import { toast } from "sonner";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
import type { LoginMethod, LoginRequest } from "@repo/embedded-wallet/types";

import { m } from "#/paraglide/messages.js";

export function useLogin() {
  const wallet = useEmbeddedWallet();
  const [pending, setPending] = useState<LoginMethod | null>(null);

  async function login(request: LoginRequest) {
    setPending(request.method);
    try {
      // Called straight from the click/submit handler: browsers block popups
      // opened after other awaits. Closing the popup resolves `false`: a
      // choice, not an error worth a red toast.
      await wallet.login(request);
    } catch (error) {
      if (import.meta.env.DEV) console.warn("Couldn't log in", error);
      toast.error(m.merchant_login_failed());
    } finally {
      setPending(null);
    }
  }

  return { login, pending };
}
