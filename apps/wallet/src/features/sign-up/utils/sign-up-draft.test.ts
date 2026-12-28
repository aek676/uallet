import { describe, expect, it } from "vitest";

import {
  parseSignUpDraft,
  restoreSignUp,
  toSignUpDraft,
} from "#/features/sign-up/utils/sign-up-draft";
import type { SignUpState } from "#/features/sign-up/utils/sign-up-state";

const EMAIL = "ana@inlumine.ual.es";
const passkey = {
  credentialId: Uint8Array.from({ length: 40 }, (_, i) => i),
  publicKey: Uint8Array.from({ length: 33 }, (_, i) => 250 - i),
};

const state: SignUpState = {
  screen: {
    step: "wallet",
    email: EMAIL,
    proof: "the-proof",
    body: null,
    notice: null,
  },
  passkey: { email: EMAIL, passkey },
  sent: null,
  attempt: 1,
};

describe("sign-up draft", () => {
  it("restores the passkey, never past the code", () => {
    const draft = toSignUpDraft(state);
    const stored: unknown = JSON.parse(JSON.stringify(draft));
    const restored = restoreSignUp(parseSignUpDraft(stored) ?? undefined);

    expect(JSON.stringify(draft)).not.toContain("the-proof");
    expect(restored.screen).toEqual({
      step: "code",
      email: EMAIL,
      codeSentAt: null,
      notice: "check-again",
    });
    expect(restored.passkey?.email).toBe(EMAIL);
    expect([...(restored.passkey?.passkey.credentialId ?? [])]).toEqual([
      ...passkey.credentialId,
    ]);
    expect([...(restored.passkey?.passkey.publicKey ?? [])]).toEqual([
      ...passkey.publicKey,
    ]);
  });

  it("keeps only another email's passkey once the sign-up ends", () => {
    const ended = {
      ...state,
      screen: { step: "wallet-exists" as const, email: EMAIL },
    };

    expect(toSignUpDraft({ ...ended, passkey: null })).toBeNull();
    expect(restoreSignUp(toSignUpDraft(ended) ?? undefined)).toMatchObject({
      screen: { step: "email" },
      passkey: { email: EMAIL },
    });
  });

  it.each([
    null,
    "text",
    {},
    { email: "ana@gmail.com", codeSentAt: 1, passkey: null },
    { email: EMAIL, codeSentAt: -1, passkey: null },
    {
      email: EMAIL,
      codeSentAt: null,
      passkey: { email: EMAIL, credentialId: "a b", publicKey: "short" },
    },
  ])("drops what it can't have written: %j", (value) => {
    expect(parseSignUpDraft(value)).toBeNull();
  });
});
