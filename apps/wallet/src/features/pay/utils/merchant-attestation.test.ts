import {
  address,
  createSolanaRpc,
  getBase64Decoder,
  type MaybeEncodedAccount,
} from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getMerchantAttestationAddress } from "@repo/payments/merchant-registry";
import { createReference } from "@repo/payments/reference";
import {
  type ExistingAccount,
  merchantAttestationAccount,
} from "@repo/payments/testing/merchant-attestation";

import { readMerchantOnChain } from "#/features/pay/utils/merchant-attestation";

const RPC_URL = "https://rpc.test";
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const ATTESTATION = await getMerchantAttestationAddress(MERCHANT);

const registered = merchantAttestationAccount({
  merchant: MERCHANT,
  address: ATTESTATION,
});

type RpcCall = { method: string; params: unknown[] };

/** An account as the RPC returns it over JSON. */
function rpcAccount(account: ExistingAccount) {
  return {
    data: [getBase64Decoder().decode(account.data), "base64"],
    executable: account.executable,
    lamports: Number(account.lamports),
    owner: account.programAddress,
    rentEpoch: 0,
    space: Number(account.space),
  };
}

function setup({
  account = registered,
  failure,
}: {
  account?: ExistingAccount | null;
  failure?: Error;
} = {}) {
  const calls: RpcCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const body: unknown = await request.json();
      if (
        typeof body !== "object" ||
        body === null ||
        !("id" in body) ||
        (typeof body.id !== "number" && typeof body.id !== "string") ||
        !("method" in body) ||
        typeof body.method !== "string" ||
        !("params" in body) ||
        !Array.isArray(body.params)
      ) {
        throw new TypeError("Unexpected RPC request");
      }
      calls.push({ method: body.method, params: body.params });
      if (failure) throw failure;
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            context: { slot: 1 },
            value: account === null ? null : rpcAccount(account),
          },
        }),
        { headers: { "content-type": "application/json" } },
      );
    }),
  );
  return { rpc: createSolanaRpc(RPC_URL), calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readMerchantOnChain", () => {
  it("reads the name of a registered merchant from its attestation", async () => {
    const { rpc, calls } = setup();

    await expect(readMerchantOnChain(rpc, MERCHANT)).resolves.toEqual({
      status: "registered",
      merchant: { address: MERCHANT, name: "Cafetería Central" },
    });
    expect(calls).toEqual([
      {
        method: "getAccountInfo",
        params: [ATTESTATION, { commitment: "confirmed", encoding: "base64" }],
      },
    ]);
  });

  it.each([
    ["there is no attestation", { account: null }, "missing"],
    [
      "the attestation is for another credential",
      {
        account: merchantAttestationAccount({
          merchant: MERCHANT,
          address: ATTESTATION,
          credential: createReference(),
        }),
      },
      "wrong-registry",
    ],
    [
      "the attestation expired",
      {
        account: merchantAttestationAccount({
          merchant: MERCHANT,
          address: ATTESTATION,
          expiry: 1n,
        }),
      },
      "expired",
    ],
  ] satisfies [string, { account: MaybeEncodedAccount | null }, string][])(
    "is not registered when %s",
    async (_, { account }, reason) => {
      const { rpc } = setup({ account });

      await expect(readMerchantOnChain(rpc, MERCHANT)).resolves.toEqual({
        status: "not-registered",
        reason,
      });
    },
  );

  it("is unavailable when the RPC fails", async () => {
    const failure = new Error("fetch failed");
    const { rpc } = setup({ failure });

    await expect(readMerchantOnChain(rpc, MERCHANT)).resolves.toEqual({
      status: "unavailable",
      cause: failure,
    });
  });
});
