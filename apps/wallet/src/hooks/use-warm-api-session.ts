import type { Address } from "@solana/kit";
import { useEffect } from "react";

import type { IdTokenSource } from "@repo/api-client/session";

import { getApiSession } from "#/lib/api-client";

/** Opens the API session as soon as the account is connected. */
export function useWarmApiSession(identity: IdTokenSource, address: Address) {
  useEffect(() => {
    getApiSession({ identity, address }).catch((error: unknown) => {
      if (import.meta.env.DEV) {
        console.warn("Couldn't open the API session", error);
      }
    });
  }, [identity, address]);
}
