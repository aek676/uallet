import { cdp } from "vitest/browser";

let authenticatorId = "";

type VirtualCredential = {
  credentialId: string;
  signCount: number;
  isResidentCredential: boolean;
  rpId?: string;
};

/** Chromium's virtual authenticator: a phone's fingerprint reader. */
export const authenticator: {
  add(): Promise<void>;
  remove(): Promise<unknown>;
  setVerified(isUserVerified: boolean): Promise<unknown>;
  credentials(): Promise<VirtualCredential[]>;
} = {
  async add() {
    await cdp().send("WebAuthn.enable");
    ({ authenticatorId } = await cdp().send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    ));
  },
  remove: () => cdp().send("WebAuthn.disable"),
  /** `false`: the student closes the prompt. */
  setVerified: (isUserVerified: boolean) =>
    cdp().send("WebAuthn.setUserVerified", {
      authenticatorId,
      isUserVerified,
    }),
  async credentials() {
    const { credentials } = await cdp().send("WebAuthn.getCredentials", {
      authenticatorId,
    });
    return credentials;
  },
};
