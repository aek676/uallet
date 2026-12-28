import type { Address } from "@solana/kit";

import type { CreationFailure } from "#/features/sign-up/utils/sign-up-errors";
import type { WalletBody } from "#/features/sign-up/utils/wallet-body";
import type { Passkey } from "#/lib/passkey";

/** The API sends one code a minute per email. */
export const RESEND_AFTER_MS = 60_000;

/** The last code sent and not used yet. In memory only. */
export type SentCode = { email: string; at: number };

/**
 * Whether `email`'s code was sent too recently to ask for another one: it still
 * works, and the API would answer `rate_limited`.
 */
export function sentRecently(
  sent: SentCode | null,
  email: string,
  now: number,
): sent is SentCode {
  return sent?.email === email && now - sent.at < RESEND_AFTER_MS;
}

/** A passkey of this sign-up, tied to the email it was created for. */
export type KeptPasskey = { email: string; passkey: Passkey };

/** Why the student has to do something again. */
export type WalletNotice = "sign-again" | "new-passkey";

export type CodeScreen = {
  step: "code";
  email: string;
  /** `null`: no code is waiting to be typed, so a new one has to be sent. */
  codeSentAt: number | null;
  notice: "check-again" | "proof-expired" | null;
};

export type WalletScreen = {
  step: "wallet";
  email: string;
  /** The email proof: in memory only. */
  proof: string;
  /** The signed body, to send again as it is. In memory only. */
  body: WalletBody | null;
  notice: WalletNotice | null;
};

export type Screen =
  | { step: "email" }
  | CodeScreen
  | WalletScreen
  | { step: "ready"; address: Address }
  | { step: "wallet-exists"; email: string }
  | { step: "daily-limit"; email: string };

export type SignUpState = {
  screen: Screen;
  passkey: KeptPasskey | null;
  sent: SentCode | null;
  /** Changes when what the passkey signs has to be asked again. */
  attempt: number;
};

export type SignUpEvent =
  | { type: "code-sent"; email: string; at: number }
  /** Back to the code already sent to `email`, without sending another. */
  | { type: "code-reused"; email: string; now: number }
  | { type: "email-changed" }
  | { type: "code-accepted"; proof: string }
  | { type: "passkey-created"; kept: KeptPasskey }
  | { type: "signed"; body: WalletBody }
  /** `GET /accounts/wallet` said something that ends the step. */
  | { type: "preparation-refused"; reason: "proof-expired" | "wallet-exists" }
  | {
      type: "creation-failed";
      failure: Exclude<CreationFailure, { kind: "retry" }>;
    }
  | { type: "created"; address: Address };

/** The kept passkey, if it's `email`'s. */
export function passkeyOf(
  { passkey }: SignUpState,
  email: string,
): Passkey | null {
  return passkey?.email === email ? passkey.passkey : null;
}

function proofExpired(state: SignUpState, email: string): SignUpState {
  return {
    ...state,
    screen: {
      step: "code",
      email,
      codeSentAt: null,
      notice: "proof-expired",
    },
  };
}

/** The sign-up of `email` is over: its passkey is no longer in progress. */
function ended(state: SignUpState, email: string, screen: Screen): SignUpState {
  return {
    ...state,
    screen,
    passkey: state.passkey?.email === email ? null : state.passkey,
  };
}

function creationFailed(
  state: SignUpState,
  screen: WalletScreen,
  failure: Extract<SignUpEvent, { type: "creation-failed" }>["failure"],
): SignUpState {
  const { email } = screen;
  switch (failure.kind) {
    case "new-code":
      return proofExpired(state, email);
    case "wallet-exists":
      return ended(state, email, { step: "wallet-exists", email });
    case "daily-limit":
      return { ...state, screen: { step: "daily-limit", email } };
    // Signed again, with the same passkey or a new one.
    default:
      return {
        ...state,
        screen: { ...screen, body: null, notice: failure.kind },
        passkey: failure.kind === "new-passkey" ? null : state.passkey,
        attempt: state.attempt + 1,
      };
  }
}

function walletStep(
  state: SignUpState,
  screen: WalletScreen,
  event: Extract<
    SignUpEvent,
    { type: "signed" | "preparation-refused" | "creation-failed" | "created" }
  >,
): SignUpState {
  const { email } = screen;
  if (event.type === "signed") {
    return { ...state, screen: { ...screen, body: event.body, notice: null } };
  }
  if (event.type === "created") {
    return ended(state, email, { step: "ready", address: event.address });
  }
  if (event.type === "creation-failed") {
    return creationFailed(state, screen, event.failure);
  }
  // With a signed body, it may be this wallet that exists: sending the body
  // again tells.
  if (screen.body !== null) return state;
  return event.reason === "proof-expired"
    ? proofExpired(state, email)
    : ended(state, email, { step: "wallet-exists", email });
}

/** Events that don't fit the current screen (a late answer) change nothing. */
export function signUpReducer(
  state: SignUpState,
  event: SignUpEvent,
): SignUpState {
  const { screen } = state;
  switch (event.type) {
    case "code-sent":
      return screen.step === "email" || screen.step === "code"
        ? {
            ...state,
            sent: { email: event.email, at: event.at },
            screen: {
              step: "code",
              email: event.email,
              codeSentAt: event.at,
              notice: null,
            },
          }
        : state;
    case "code-reused":
      return screen.step === "email" &&
        sentRecently(state.sent, event.email, event.now)
        ? {
            ...state,
            screen: {
              step: "code",
              email: event.email,
              codeSentAt: state.sent.at,
              notice: null,
            },
          }
        : state;
    case "email-changed":
      return screen.step === "code"
        ? { ...state, screen: { step: "email" } }
        : state;
    case "code-accepted":
      return screen.step === "code"
        ? {
            ...state,
            sent: null,
            attempt: state.attempt + 1,
            screen: {
              step: "wallet",
              email: screen.email,
              proof: event.proof,
              body: null,
              notice: null,
            },
          }
        : state;
    // Kept on any screen: the passkey is already on the device.
    case "passkey-created":
      return {
        ...state,
        passkey: event.kept,
        screen: screen.step === "wallet" ? { ...screen, notice: null } : screen,
      };
    default:
      return screen.step === "wallet"
        ? walletStep(state, screen, event)
        : state;
  }
}
