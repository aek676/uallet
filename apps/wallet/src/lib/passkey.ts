import type { ReadonlyUint8Array } from "@solana/kit";

import type { SignWithPasskey } from "@repo/payments/swig-payment";
import {
  readPasskeyAssertion,
  readPasskeyPublicKey,
} from "@repo/payments/webauthn";

export type Passkey = {
  credentialId: ReadonlyUint8Array;
  /** Compressed P-256, 33 bytes. The browser gives it only on creation. */
  publicKey: ReadonlyUint8Array;
};

export type PasskeyProblem =
  /** Closed or timed out: browsers don't say which. */
  | "cancelled"
  /** This browser or device can't make a passkey that Solana accepts. */
  | "unsupported"
  | "failed";

export class PasskeyError extends Error {
  override name = "PasskeyError";
  readonly problem: PasskeyProblem;

  constructor(problem: PasskeyProblem, cause?: unknown) {
    super(`Passkey: ${problem}`, { cause });
    this.problem = problem;
  }
}

/** COSE's ES256: P-256, the only curve of passkeys that Solana checks. */
const ES256 = -7;

const PROBLEMS: Record<string, PasskeyProblem> = {
  NotAllowedError: "cancelled",
  AbortError: "cancelled",
  NotSupportedError: "unsupported",
  // No discoverable credentials or no fingerprint, face or PIN.
  ConstraintError: "unsupported",
};

export function supportsPasskeys(): boolean {
  return typeof PublicKeyCredential !== "undefined";
}

async function ask(
  request: () => Promise<Credential | null>,
): Promise<PublicKeyCredential> {
  if (!supportsPasskeys()) throw new PasskeyError("unsupported");
  let credential;
  try {
    credential = await request();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    throw new PasskeyError(PROBLEMS[name] ?? "failed", error);
  }
  if (!(credential instanceof PublicKeyCredential)) {
    throw new PasskeyError("failed");
  }
  return credential;
}

/**
 * Creates a passkey for this page's domain. Call it straight from a click:
 * Safari may refuse it otherwise. `email` only names it on the device.
 *
 * It's discoverable, to log in later without typing the email. Its user id is
 * random: a repeated one would replace the earlier passkey, which may already
 * be a wallet's only key.
 */
export async function createPasskey(email: string): Promise<Passkey> {
  const { rawId, response } = await ask(() =>
    navigator.credentials.create({
      publicKey: {
        rp: { name: "Uallet" },
        user: {
          id: crypto.getRandomValues(new Uint8Array(32)),
          name: email,
          displayName: email,
        },
        // Nobody checks it: the passkey proves itself when it signs the
        // guardian, and we ask for no attestation.
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [{ type: "public-key", alg: ES256 }],
        authenticatorSelection: {
          residentKey: "required",
          requireResidentKey: true,
          userVerification: "required",
        },
        attestation: "none",
      },
    }),
  );
  if (!(response instanceof AuthenticatorAttestationResponse)) {
    throw new PasskeyError("failed");
  }
  const publicKey = readPasskeyPublicKey(response);
  if (publicKey === undefined) throw new PasskeyError("unsupported");
  return { credentialId: new Uint8Array(rawId), publicKey };
}

/**
 * Asks a passkey of this page's domain to sign: one of `allowCredentials`, or,
 * without any, whichever the student picks on the device.
 */
async function assert(
  challenge: ReadonlyUint8Array,
  allowCredentials?: PublicKeyCredentialDescriptor[],
) {
  const { rawId, response } = await ask(() =>
    navigator.credentials.get({
      publicKey: {
        challenge: new Uint8Array(challenge),
        allowCredentials,
        userVerification: "required",
      },
    }),
  );
  if (!(response instanceof AuthenticatorAssertionResponse)) {
    throw new PasskeyError("failed");
  }
  return {
    credentialId: new Uint8Array(rawId),
    assertion: readPasskeyAssertion(response),
  };
}

/** Signs with that passkey and no other. Like `createPasskey`, from a click. */
export function signWithPasskey({
  credentialId,
}: Pick<Passkey, "credentialId">): SignWithPasskey {
  return async (challenge) => {
    const { assertion } = await assert(challenge, [
      { type: "public-key", id: new Uint8Array(credentialId) },
    ]);
    return assertion;
  };
}

/**
 * Signs with whichever passkey of the device the student picks, and says which
 * one: the login, with nothing typed. From a click too.
 */
export function signWithAnyPasskey(challenge: ReadonlyUint8Array) {
  return assert(challenge);
}
