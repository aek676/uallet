import { z } from "zod";

import { studentEmailSchema } from "@repo/accounts/student-email";
import {
  createSampleStore,
  type SampleStore,
} from "@repo/payments/sample-store";

import {
  BASE64_URL,
  fromBase64Url,
  toBase64Url,
} from "#/features/sign-up/utils/base64-url";
import type { SignUpState } from "#/features/sign-up/utils/sign-up-state";

export const SIGN_UP_DRAFT_KEY = "uallet:sign-up";

const email = studentEmailSchema();

/**
 * What survives a reload: iOS drops the tab while the student reads the email.
 * Never the email proof nor the signed body.
 */
const draftSchema = z.object({
  email: email.nullable(),
  codeSentAt: z.number().int().nonnegative().nullable(),
  passkey: z
    .object({
      email,
      credentialId: z.string().regex(BASE64_URL).max(1364),
      // 33 bytes: a compressed P-256 key.
      publicKey: z.string().regex(BASE64_URL).length(44),
    })
    .nullable(),
});

export type SignUpDraft = z.infer<typeof draftSchema>;

export function parseSignUpDraft(value: unknown): SignUpDraft | null {
  const result = draftSchema.safeParse(value);
  return result.success ? result.data : null;
}

function sessionStorageOrNull(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    // Reading the property throws when the browser blocks storage.
    return null;
  }
}

export function createSignUpDraftStore(): SampleStore<SignUpDraft> {
  return createSampleStore({
    key: SIGN_UP_DRAFT_KEY,
    limit: 1,
    parse: parseSignUpDraft,
    storage: sessionStorageOrNull(),
  });
}

/** `null`: nothing to keep. */
export function toSignUpDraft({
  screen,
  passkey,
}: SignUpState): SignUpDraft | null {
  const kept = passkey && {
    email: passkey.email,
    credentialId: toBase64Url(passkey.passkey.credentialId),
    publicKey: toBase64Url(passkey.passkey.publicKey),
  };
  switch (screen.step) {
    case "code":
      return {
        email: screen.email,
        codeSentAt: screen.codeSentAt,
        passkey: kept,
      };
    // The code is used up.
    case "wallet":
    case "daily-limit":
      return { email: screen.email, codeSentAt: null, passkey: kept };
    default:
      return kept ? { email: null, codeSentAt: null, passkey: kept } : null;
  }
}

/** Where a reload lands: never past the code, whose proof is gone. */
export function restoreSignUp(draft: SignUpDraft | undefined): SignUpState {
  const passkey = draft?.passkey
    ? {
        email: draft.passkey.email,
        passkey: {
          credentialId: fromBase64Url(draft.passkey.credentialId),
          publicKey: fromBase64Url(draft.passkey.publicKey),
        },
      }
    : null;
  return {
    screen: draft?.email
      ? {
          step: "code",
          email: draft.email,
          codeSentAt: draft.codeSentAt,
          notice: draft.codeSentAt === null ? "check-again" : null,
        }
      : { step: "email" },
    passkey,
    sent:
      draft?.email && draft.codeSentAt !== null
        ? { email: draft.email, at: draft.codeSentAt }
        : null,
    attempt: 0,
  };
}
