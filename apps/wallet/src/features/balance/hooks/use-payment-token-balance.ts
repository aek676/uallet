import {
  type Address,
  type Base64EncodedDataResponse,
  getBase64Encoder,
  lamports,
} from "@solana/kit";
import { useClient, useTrackedData } from "@solana/react";
import { useEffect, useMemo, useState } from "react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import {
  getAssociatedTokenAddress,
  readTokenBalance,
  type TokenBalance,
} from "@repo/payments/token-account";

import { useLoadTimeout } from "#/features/balance/hooks/use-load-timeout";
import type { SolanaClient } from "#/lib/solana-client";

const LOAD_TIMEOUT_MS = 10_000;

type AccountInfo = Readonly<{
  data: Base64EncodedDataResponse;
  lamports: bigint;
  owner: Address;
}>;

/**
 * The RPC's answer, for `readTokenBalance`. Never throws: the Kit store calls
 * the mappers in a subscription callback, where a throw escapes as an uncaught
 * error instead of an `error` status.
 */
function toBalance(
  account: AccountInfo | null,
  ata: Address,
  owner: Address,
): TokenBalance {
  try {
    return readTokenBalance(
      account && {
        data: getBase64Encoder().encode(account.data[0]),
        lamports: lamports(account.lamports),
        programAddress: account.owner,
      },
      { ata, owner, token: PAYMENT_TOKEN },
    );
  } catch (error) {
    return { invalid: error instanceof Error ? error.message : String(error) };
  }
}

function usePaymentTokenAccount(owner: Address): Address | undefined {
  const [ata, setAta] = useState<{ owner: Address; ata: Address }>();

  useEffect(() => {
    let stale = false;
    void getAssociatedTokenAddress(owner, PAYMENT_TOKEN).then((address) => {
      if (!stale) setAta({ owner, ata: address });
    });
    return () => {
      stale = true;
    };
  }, [owner]);

  return ata?.owner === owner ? ata.ata : undefined;
}

/**
 * Balance of the payment token (`PAYMENT_TOKEN`) for `owner`, kept live:
 * reads the token account and watches it over WebSocket, which also covers
 * the first deposit (the subscription fires when the account is created).
 */
export function usePaymentTokenBalance(owner: Address) {
  const { rpc, rpcSubscriptions } = useClient<SolanaClient>();
  const ata = usePaymentTokenAccount(owner);

  const spec = useMemo(() => {
    if (!ata) return null;
    const config = { commitment: "confirmed", encoding: "base64" } as const;
    return {
      initialValueSource: rpc.getAccountInfo(ata, config),
      initialValueMapper: (account: AccountInfo | null) =>
        toBalance(account, ata, owner),
      streamSource: rpcSubscriptions.accountNotifications(ata, config),
      streamValueMapper: (account: AccountInfo) =>
        toBalance(account, ata, owner),
    };
  }, [rpc, rpcSubscriptions, ata, owner]);

  const { data, error, refresh, status } = useTrackedData(spec);
  const timedOut = useLoadTimeout(status === "loading", LOAD_TIMEOUT_MS);

  const balance = data?.value;
  const invalid = balance && "invalid" in balance ? balance.invalid : undefined;

  return {
    amount: balance && "amount" in balance ? balance.amount : undefined,
    error:
      status === "error"
        ? error
        : timedOut
          ? new Error("Timed out loading the token balance")
          : invalid !== undefined
            ? new Error(invalid)
            : undefined,
    refreshing: status === "loading" && !timedOut,
    refresh: () => refresh(),
  };
}
