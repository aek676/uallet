import {
  blockhash,
  compileTransaction,
  createKeyPairSignerFromPrivateKeyBytes,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  setTransactionMessageFeePayerSigner,
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
  SOLANA_ERROR__TRANSACTION__SIGNATURES_MISSING,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  SolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
} from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createSlotSource,
  createTransactionSender,
  rpcErrorCode,
} from "#/lib/solana-rpc";

const URL = "http://rpc.test";

const feePayer = await createKeyPairSignerFromPrivateKeyBytes(
  crypto.getRandomValues(new Uint8Array(32)),
);
const lifetime = {
  blockhash: blockhash("EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k"),
  lastValidBlockHeight: 100n,
};
const transaction = await signTransactionMessageWithSigners(
  pipe(
    createTransactionMessage({ version: 1 }),
    (message) => setTransactionMessageFeePayerSigner(feePayer, message),
    (message) => setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
  ),
);

type Reply = { result: unknown } | { error: unknown } | Error;
type Call = { method: string; params: unknown[] };

const sent: Reply = { result: "1".repeat(64) };
const status = (confirmationStatus: string, err: unknown = null): Reply => ({
  result: {
    context: { slot: 1 },
    value: [{ slot: 1, confirmations: 1, confirmationStatus, err }],
  },
});
const unknownStatus: Reply = {
  result: { context: { slot: 1 }, value: [null] },
};
const preflightFailure = (err: string): Reply => ({
  error: {
    code: -32_002,
    message: "Transaction simulation failed",
    data: { err, logs: ["Program log: an address"] },
  },
});

/** Answers each method with its replies in order, repeating the last one. */
function stubRpc(replies: Record<string, [Reply, ...Reply[]]>) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
    // oxlint-disable-next-line no-unsafe-assignment -- Kit's own request body
    const { id, method, params }: Call & { id: unknown } = JSON.parse(
      init.body,
    );
    const seen = calls.filter((call) => call.method === method).length;
    calls.push({ method, params });
    const queue = replies[method];
    const reply = queue?.[Math.min(seen, queue.length - 1)];
    if (reply === undefined) throw new Error(`Unexpected ${method}`);
    return reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve(Response.json({ jsonrpc: "2.0", id, ...reply }));
  });
  const called = (method: string) =>
    calls.filter((call) => call.method === method);
  return { called };
}

/** Waits long enough for a loaded machine; `GIVE_UP_SOON` for what never lands. */
const sender = (options = {}) =>
  createTransactionSender(URL, {
    timeoutMs: 4_000,
    pollMs: 5,
    resendMs: 1_000,
    ...options,
  });

const GIVE_UP_SOON = { timeoutMs: 100 };

const timeout = new DOMException("Timed out", "TimeoutError");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createTransactionSender", () => {
  it("sends with preflight and waits until it's confirmed", async () => {
    const { called } = stubRpc({
      sendTransaction: [sent],
      getSignatureStatuses: [
        unknownStatus,
        status("processed"),
        status("confirmed"),
      ],
    });

    await expect(sender()(transaction)).resolves.toStrictEqual({ ok: true });
    expect(called("sendTransaction")).toHaveLength(1);
    expect(called("sendTransaction")[0]?.params[1]).toMatchObject({
      encoding: "base64",
      maxRetries: 0,
      preflightCommitment: "confirmed",
      skipPreflight: false,
    });
    expect(called("getSignatureStatuses")).toHaveLength(3);
  });

  it("is rejected, with the reason's code, when preflight refuses it", async () => {
    const { called } = stubRpc({
      sendTransaction: [preflightFailure("BlockhashNotFound")],
    });

    await expect(sender()(transaction)).resolves.toStrictEqual({
      ok: false,
      error: "rejected",
      code: SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
    });
    expect(called("getSignatureStatuses")).toHaveLength(0);
  });

  it("polls when preflight says it was already processed", async () => {
    stubRpc({
      sendTransaction: [preflightFailure("AlreadyProcessed")],
      getSignatureStatuses: [status("finalized")],
    });

    await expect(sender()(transaction)).resolves.toStrictEqual({ ok: true });
  });

  it("fails when it landed with an error", async () => {
    stubRpc({
      sendTransaction: [sent],
      getSignatureStatuses: [
        status("confirmed", { InstructionError: [0, { Custom: 1 }] }),
      ],
    });

    await expect(sender()(transaction)).resolves.toStrictEqual({
      ok: false,
      error: "failed",
      code: SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
    });
  });

  it("isn't confirmed past the deadline, and resends the same bytes meanwhile", async () => {
    const { called } = stubRpc({
      sendTransaction: [sent],
      getSignatureStatuses: [status("processed")],
    });

    await expect(
      sender({ ...GIVE_UP_SOON, resendMs: 20 })(transaction),
    ).resolves.toStrictEqual({
      ok: false,
      error: "not_confirmed",
    });
    const [first, ...resends] = called("sendTransaction");
    expect(resends.length).toBeGreaterThan(0);
    for (const resend of resends) {
      expect(resend.params[0]).toBe(first?.params[0]);
      expect(resend.params[1]).toMatchObject({
        maxRetries: 0,
        skipPreflight: true,
      });
    }
  });

  it("keeps polling after a poll fails", async () => {
    stubRpc({
      sendTransaction: [sent],
      getSignatureStatuses: [
        new TypeError("fetch failed"),
        status("confirmed"),
      ],
    });

    await expect(sender()(transaction)).resolves.toStrictEqual({ ok: true });
  });

  it("still polls when the send times out, since it may have arrived", async () => {
    stubRpc({
      sendTransaction: [timeout],
      getSignatureStatuses: [unknownStatus, status("confirmed")],
    });

    await expect(sender()(transaction)).resolves.toStrictEqual({ ok: true });
  });

  it("isn't confirmed, with the send's code, when the send times out and it never shows", async () => {
    stubRpc({
      sendTransaction: [timeout],
      getSignatureStatuses: [unknownStatus],
    });

    await expect(sender(GIVE_UP_SOON)(transaction)).resolves.toStrictEqual({
      ok: false,
      error: "not_confirmed",
      code: "TimeoutError",
    });
  });

  it("resends with preflight while no send has passed it", async () => {
    const { called } = stubRpc({
      sendTransaction: [timeout],
      getSignatureStatuses: [unknownStatus],
    });

    await sender({ ...GIVE_UP_SOON, resendMs: 20 })(transaction);

    const resends = called("sendTransaction").slice(1);
    expect(resends.length).toBeGreaterThan(0);
    for (const resend of resends) {
      expect(resend.params[1]).toMatchObject({ skipPreflight: false });
    }
  });

  it("refuses to send a transaction that lacks a signature", async () => {
    const { called } = stubRpc({});
    const unsigned = compileTransaction(
      pipe(
        createTransactionMessage({ version: 1 }),
        (message) => setTransactionMessageFeePayer(feePayer.address, message),
        (message) =>
          setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
      ),
    );

    await expect(sender()(unsigned)).rejects.toMatchObject({
      context: { __code: SOLANA_ERROR__TRANSACTION__SIGNATURES_MISSING },
    });
    expect(called("sendTransaction")).toHaveLength(0);
  });
});

describe("createSlotSource", () => {
  it("reads the confirmed slot", async () => {
    const { called } = stubRpc({ getSlot: [{ result: 42 }] });

    await expect(createSlotSource(URL)()).resolves.toBe(42n);
    expect(called("getSlot")[0]?.params).toStrictEqual([
      { commitment: "confirmed" },
    ]);
  });
});

describe("rpcErrorCode", () => {
  it("gives a SolanaError's code, or else the error's name, never a message", () => {
    const error = new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
      headers: new Headers(),
      message: "an address",
      statusCode: 429,
    });

    expect(rpcErrorCode(error)).toBe(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR);
    expect(rpcErrorCode(timeout)).toBe("TimeoutError");
    expect(rpcErrorCode("an address")).toBeUndefined();
  });
});
