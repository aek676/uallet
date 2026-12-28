import { address, blockhash } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp } from "vitest/browser";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getSwigConfigAddress } from "@repo/payments/swig-payment";
import {
  checkSwigWalletCreation,
  signGuardian,
} from "@repo/payments/swig-wallet-creation";

import { createPasskey, signWithPasskey } from "#/lib/passkey";

const EMAIL = "ana@inlumine.ual.es";
const SLOT = 10_000n;
const id = Uint8Array.from({ length: 32 }, (_, i) => i);
const feePayer = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");

let authenticatorId = "";

beforeEach(async () => {
  await cdp().send("WebAuthn.enable");
  ({ authenticatorId } = await cdp().send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  }));
});

afterEach(async () => {
  await cdp().send("WebAuthn.disable");
});

async function storedCredentials() {
  const { credentials } = await cdp().send("WebAuthn.getCredentials", {
    authenticatorId,
  });
  return credentials;
}

describe("createPasskey", () => {
  it("creates a discoverable passkey", async () => {
    const passkey = await createPasskey(EMAIL);

    expect(passkey.publicKey).toHaveLength(33);
    expect(await storedCredentials()).toMatchObject([
      { isResidentCredential: true, rpId: location.hostname },
    ]);
  });

  it("never replaces an earlier one of the same email", async () => {
    await createPasskey(EMAIL);
    await createPasskey(EMAIL);

    expect(await storedCredentials()).toHaveLength(2);
  });

  it("says when the student doesn't pass the verification", async () => {
    await cdp().send("WebAuthn.setUserVerified", {
      authenticatorId,
      isUserVerified: false,
    });

    await expect(createPasskey(EMAIL)).rejects.toMatchObject({
      name: "PasskeyError",
      problem: "cancelled",
    });
  });
});

describe("signWithPasskey", () => {
  it("signs a guardian that the API's check accepts", async () => {
    const passkey = await createPasskey(EMAIL);
    const assertion = await signGuardian({
      config: await getSwigConfigAddress(id),
      feePayer,
      passkey: passkey.publicKey,
      slot: SLOT,
      sign: signWithPasskey(passkey),
    });

    expect(
      await checkSwigWalletCreation({
        id,
        feePayer,
        passkey: passkey.publicKey,
        slot: SLOT,
        assertion,
        token: PAYMENT_TOKEN,
        lifetime: {
          blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
          lastValidBlockHeight: 1_000n,
        },
        currentSlot: SLOT + 10n,
      }),
    ).toMatchObject({ ok: true });
  });

  it("uses that passkey, not another one of the device", async () => {
    const first = await createPasskey(EMAIL);
    await createPasskey(EMAIL);
    await signWithPasskey(first)(new Uint8Array(32));

    const used = (await storedCredentials()).filter(
      ({ signCount }) => signCount > 1,
    );
    expect(used.map(({ credentialId }) => credentialId)).toEqual([
      new Uint8Array(first.credentialId).toBase64(),
    ]);
  });
});
