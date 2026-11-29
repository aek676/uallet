import { address, createNoopSigner } from "@solana/kit";
import {
  StandardConnect,
  type StandardConnectOutput,
  StandardEvents,
  type StandardEventsChangeProperties,
} from "@wallet-standard/features";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONNECT_TIMEOUT_MS,
  type CreateSigner,
  type SolanaAccountState,
  type SolanaWallet,
  watchSolanaAccount,
} from "#/web3auth/solana-account";

const ALICE = address("E7WGiiArvJQXHBbBB25SrZN1GTXaqmx4nwG8Yg7jLvSc");
const BOB = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

type Account = SolanaWallet["accounts"][number];

function account(owner: string): Account {
  return {
    address: owner,
    publicKey: new Uint8Array(32),
    chains: ["solana:devnet"],
    features: [],
  };
}

type FakeWalletOptions = {
  accounts?: Account[];
  /** Omit for a wallet without `standard:connect`. */
  connect?: () => Promise<StandardConnectOutput>;
};

function fakeWallet({ accounts = [], connect }: FakeWalletOptions = {}) {
  const listeners = new Set<
    (properties: StandardEventsChangeProperties) => void
  >();
  const connectSpy = vi.fn<() => Promise<StandardConnectOutput>>(connect);
  const wallet: SolanaWallet = {
    version: "1.0.0",
    name: "Fake",
    icon: "data:image/svg+xml;base64,",
    chains: ["solana:devnet"],
    accounts,
    features: {
      ...(connect && {
        [StandardConnect]: { version: "1.0.0", connect: connectSpy },
      }),
      [StandardEvents]: {
        version: "1.0.0",
        on: (
          _event: "change",
          listener: (properties: StandardEventsChangeProperties) => void,
        ) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  };
  const emit = (next: Account[]) => {
    for (const listener of listeners) listener({ accounts: next });
  };
  return { wallet, connect: connectSpy, emit, listeners };
}

/** One signer per address, so the expected states can name it. */
const SIGNERS = {
  [ALICE]: createNoopSigner(ALICE),
  [BOB]: createNoopSigner(BOB),
};

const createSigner = vi.fn<CreateSigner>(
  (_wallet, { address: owner }) => SIGNERS[address(owner)],
);

function watch(wallet: SolanaWallet | null, timeoutMs?: number) {
  const states: SolanaAccountState[] = [];
  const stop = watchSolanaAccount(wallet, (state) => states.push(state), {
    createSigner,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
  return { states, stop };
}

describe("watchSolanaAccount", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    createSigner.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports the loaded account at once", () => {
    const { wallet, connect } = fakeWallet({ accounts: [account(ALICE)] });
    const { states } = watch(wallet);

    expect(states).toStrictEqual([
      { status: "connected", address: ALICE, signer: SIGNERS[ALICE] },
    ]);
    expect(createSigner).toHaveBeenCalledExactlyOnceWith(
      wallet,
      account(ALICE),
    );
    expect(connect).not.toHaveBeenCalled();
  });

  it("connects silently when the accounts aren't loaded yet", async () => {
    const { wallet, connect } = fakeWallet({
      connect: () => Promise.resolve({ accounts: [account(ALICE)] }),
    });
    const { states } = watch(wallet);
    expect(states).toStrictEqual([]);

    await vi.advanceTimersByTimeAsync(0);
    expect(connect).toHaveBeenCalledExactlyOnceWith({ silent: true });
    expect(states).toStrictEqual([
      { status: "connected", address: ALICE, signer: SIGNERS[ALICE] },
    ]);
  });

  it("fails if connecting hangs past the timeout", async () => {
    const { wallet } = fakeWallet({ connect: () => new Promise(() => {}) });
    const { states } = watch(wallet, 500);

    await vi.advanceTimersByTimeAsync(499);
    expect(states).toStrictEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(states).toStrictEqual([
      { status: "error", error: new Error("Timed out after 500 ms") },
    ]);
  });

  it("fails if connecting fails", async () => {
    const failure = new Error("RPC down");
    const { wallet } = fakeWallet({ connect: () => Promise.reject(failure) });
    const { states } = watch(wallet);

    await vi.advanceTimersByTimeAsync(0);
    expect(states).toStrictEqual([{ status: "error", error: failure }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails without a wallet, once the timeout passes", async () => {
    const { states } = watch(null);

    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1);
    expect(states).toStrictEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(states).toStrictEqual([
      { status: "error", error: new Error("No Solana wallet") },
    ]);
  });

  it("fails if the wallet has no accounts and can't connect", () => {
    const { wallet } = fakeWallet();
    const { states } = watch(wallet);

    expect(states).toStrictEqual([
      { status: "error", error: new Error("The Solana wallet can't connect") },
    ]);
  });

  it("fails if the account's address isn't a Solana address", async () => {
    const { wallet } = fakeWallet({
      connect: () => Promise.resolve({ accounts: [account("0xnot-solana")] }),
    });
    const { states } = watch(wallet);

    await vi.advanceTimersByTimeAsync(0);
    expect(states).toStrictEqual([
      { status: "error", error: new Error("No Solana account") },
    ]);
  });

  it("fails if the signer can't be created", () => {
    const failure = new Error("No signing feature");
    createSigner.mockImplementationOnce(() => {
      throw failure;
    });
    const { wallet } = fakeWallet({ accounts: [account(ALICE)] });
    const { states } = watch(wallet);

    expect(states).toStrictEqual([{ status: "error", error: failure }]);
  });

  it("follows account changes, keeping the signer while the address stays", () => {
    const { wallet, emit } = fakeWallet({ accounts: [account(ALICE)] });
    const { states } = watch(wallet);

    emit([account(ALICE)]);
    expect(states).toHaveLength(1);
    expect(createSigner).toHaveBeenCalledOnce();

    emit([account(BOB)]);
    expect(states).toStrictEqual([
      { status: "connected", address: ALICE, signer: SIGNERS[ALICE] },
      { status: "connected", address: BOB, signer: SIGNERS[BOB] },
    ]);

    emit([]);
    expect(states.at(-1)).toStrictEqual({
      status: "error",
      error: new Error("No Solana account"),
    });
  });

  it("reports nothing once stopped, and stops listening", async () => {
    let resolve!: (output: StandardConnectOutput) => void;
    const { wallet, listeners } = fakeWallet({
      connect: () =>
        new Promise((resolveConnect) => {
          resolve = resolveConnect;
        }),
    });
    const { states, stop } = watch(wallet);
    expect(listeners.size).toBe(1);

    stop();
    expect(listeners.size).toBe(0);

    resolve({ accounts: [account(ALICE)] });
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS);
    expect(states).toStrictEqual([]);
  });

  it("clears the timeout without a wallet once stopped", async () => {
    const { states, stop } = watch(null);
    stop();

    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS);
    expect(states).toStrictEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
