import { address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { EMAIL_CODE_RESEND_MS } from "@repo/accounts/email-code";

import {
  passkeyOf,
  type SignUpEvent,
  signUpReducer,
  type SignUpState,
} from "#/features/sign-up/utils/sign-up-state";
import type { WalletBody } from "#/features/sign-up/utils/wallet-body";

const EMAIL = "ana@inlumine.ual.es";
const OTHER = "luis@inlumine.ual.es";
const ADDRESS = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const passkey = {
  credentialId: new Uint8Array([1]),
  publicKey: new Uint8Array(33),
};
const body: WalletBody = {
  credentialId: "AQ",
  publicKey: "A".repeat(44),
  slot: "1",
  assertion: { authenticatorData: "A", clientDataJson: "A", signature: "A" },
};

const start: SignUpState = {
  screen: { step: "email" },
  passkey: null,
  sent: null,
  attempt: 0,
};

const run = (events: SignUpEvent[], state = start) =>
  events.reduce(signUpReducer, state);

const atWallet = run([
  { type: "code-sent", email: EMAIL, at: 1 },
  { type: "code-accepted", proof: "proof" },
]);
const signed = run(
  [
    { type: "passkey-created", kept: { email: EMAIL, passkey } },
    { type: "signed", body },
  ],
  atWallet,
);

describe("signUpReducer", () => {
  it("goes from the email to a ready wallet", () => {
    const state = run([{ type: "created", address: ADDRESS }], signed);

    expect(state.screen).toEqual({ step: "ready", address: ADDRESS });
    expect(state.passkey).toBeNull();
  });

  it.each([
    ["sign-again", passkey],
    ["new-passkey", null],
  ] as const)("drops the body on %s", (kind, kept) => {
    const state = run([{ type: "creation-failed", failure: { kind } }], signed);

    expect(state.screen).toMatchObject({
      step: "wallet",
      body: null,
      notice: kind,
    });
    expect(passkeyOf(state, EMAIL)).toBe(kept);
    expect(state.attempt).toBeGreaterThan(signed.attempt);
  });

  it("keeps the passkey when the proof expires", () => {
    const state = run(
      [{ type: "creation-failed", failure: { kind: "new-code" } }],
      signed,
    );

    expect(state.screen).toEqual({
      step: "code",
      email: EMAIL,
      codeSentAt: null,
      notice: "proof-expired",
    });
    expect(passkeyOf(state, EMAIL)).toBe(passkey);
  });

  it("ignores what the preparation says once there's a signed body", () => {
    const state = run(
      [{ type: "preparation-refused", reason: "wallet-exists" }],
      signed,
    );

    expect(state).toBe(signed);
  });

  it("never gives one email's passkey to another", () => {
    const state = run(
      [
        { type: "preparation-refused", reason: "proof-expired" },
        { type: "email-changed" },
        { type: "code-sent", email: OTHER, at: 2 },
        { type: "code-accepted", proof: "proof" },
      ],
      run(
        [{ type: "passkey-created", kept: { email: EMAIL, passkey } }],
        atWallet,
      ),
    );

    expect(passkeyOf(state, OTHER)).toBeNull();
    expect(passkeyOf(state, EMAIL)).toBe(passkey);
    // The other email having a wallet says nothing about this passkey.
    const ended = run(
      [{ type: "preparation-refused", reason: "wallet-exists" }],
      state,
    );
    expect(passkeyOf(ended, EMAIL)).toBe(passkey);
  });

  it("keeps a passkey that arrives after its screen is gone", () => {
    const state = run(
      [
        { type: "preparation-refused", reason: "proof-expired" },
        { type: "passkey-created", kept: { email: EMAIL, passkey } },
      ],
      atWallet,
    );

    expect(state.screen.step).toBe("code");
    expect(passkeyOf(state, EMAIL)).toBe(passkey);
  });

  it("goes back to a code sent less than a minute ago", () => {
    const back = run([
      { type: "code-sent", email: EMAIL, at: 1 },
      { type: "email-changed" },
    ]);
    const reuse = (email: string, now: number) =>
      run([{ type: "code-reused", email, now }], back);

    expect(reuse(EMAIL, EMAIL_CODE_RESEND_MS).screen).toEqual({
      step: "code",
      email: EMAIL,
      codeSentAt: 1,
      notice: null,
    });
    expect(reuse(EMAIL, 1 + EMAIL_CODE_RESEND_MS)).toBe(back);
    expect(reuse(OTHER, 2)).toBe(back);
  });

  it("forgets a code once it's used", () => {
    expect(atWallet.sent).toBeNull();
  });

  it("ignores late events that don't fit the screen", () => {
    expect(run([{ type: "code-accepted", proof: "proof" }])).toBe(start);
    expect(run([{ type: "created", address: ADDRESS }])).toBe(start);
  });
});
