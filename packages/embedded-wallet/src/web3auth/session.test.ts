import { address, createNoopSigner } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { toWalletSession, type Web3AuthState } from "#/web3auth/session";

const ALICE = address("E7WGiiArvJQXHBbBB25SrZN1GTXaqmx4nwG8Yg7jLvSc");
const signer = createNoopSigner(ALICE);
const identity = { getIdToken: () => Promise.resolve("id-token") };
const user = { email: "alice@inlumine.ual.es" };

const connected: Web3AuthState = {
  initError: null,
  isInitialized: true,
  isConnected: true,
  account: { status: "connected", address: ALICE, signer },
  user,
  identity,
};

describe("toWalletSession", () => {
  it("is logged in once the account is connected", () => {
    expect(toWalletSession(connected)).toStrictEqual({
      status: "logged-in",
      user,
      address: ALICE,
      signer,
      identity,
    });
  });

  it("keeps the account's and the identity's references", () => {
    const session = toWalletSession(connected);
    expect(session.status === "logged-in" && session.signer).toBe(signer);
    expect(session.status === "logged-in" && session.identity).toBe(identity);
  });

  it("is an error if the SDK failed to start, whatever else", () => {
    const error = new Error("init");
    expect(toWalletSession({ ...connected, initError: error })).toStrictEqual({
      status: "error",
      error,
    });
  });

  it("is loading while the SDK starts", () => {
    expect(
      toWalletSession({ ...connected, isInitialized: false }),
    ).toStrictEqual({ status: "loading" });
    expect(toWalletSession({ ...connected, identity: null })).toStrictEqual({
      status: "loading",
    });
  });

  it("is logged out once started and not connected", () => {
    expect(
      toWalletSession({ ...connected, isConnected: false, account: undefined }),
    ).toStrictEqual({ status: "logged-out" });
  });

  it("is loading while the account connects", () => {
    expect(
      toWalletSession({ ...connected, account: { status: "connecting" } }),
    ).toStrictEqual({ status: "loading" });
    expect(toWalletSession({ ...connected, account: undefined })).toStrictEqual(
      { status: "loading" },
    );
  });

  it("is an error if the account failed to load", () => {
    const error = new Error("No Solana account");
    expect(
      toWalletSession({ ...connected, account: { status: "error", error } }),
    ).toStrictEqual({ status: "error", error });
  });
});
