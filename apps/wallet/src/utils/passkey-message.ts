import { PasskeyError } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";

export type PasskeyMessage = {
  text: string;
  /** Closing the prompt is a choice: not shown as an error. */
  isError: boolean;
};

/** Creating a passkey or signing with it. */
export function passkeyMessage(error: unknown): PasskeyMessage {
  const problem = error instanceof PasskeyError ? error.problem : "failed";
  switch (problem) {
    case "cancelled":
      return { text: m.wallet_passkey_cancelled(), isError: false };
    case "unsupported":
      return { text: m.wallet_passkey_unsupported(), isError: true };
    default:
      return { text: m.wallet_passkey_failed(), isError: true };
  }
}
