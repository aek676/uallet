import { p256 } from "@noble/curves/nist.js";
import { describe, expect, it } from "vitest";

import {
  decodeWebAuthnPayload,
  encodeWebAuthnPayload,
  readPasskeyAssertion,
  readPasskeyPublicKey,
} from "./webauthn";

const authenticatorData = new Uint8Array(37).fill(7);
const clientDataJson = new TextEncoder().encode('{"type":"webauthn.get"}');

describe("readPasskeyAssertion", () => {
  const secretKey = p256.utils.randomSecretKey();
  const message = new Uint8Array([1, 2, 3]);
  const low = p256.Signature.fromBytes(
    p256.sign(message, secretKey, { lowS: true }),
  );
  const high = new p256.Signature(low.r, p256.Point.Fn.neg(low.s));

  it.each([
    ["low", low],
    ["high", high],
  ])("gives the low s of a DER signature with a %s one", (_, signature) => {
    const assertion = readPasskeyAssertion({
      authenticatorData: authenticatorData.buffer,
      clientDataJSON: clientDataJson.buffer,
      signature: new Uint8Array(signature.toBytes("der")).buffer,
    });

    expect(assertion).toEqual({
      authenticatorData,
      clientDataJson,
      signature: low.toBytes("compact"),
    });
  });
});

async function exportKey(algorithm: EcKeyGenParams) {
  const { publicKey } = await crypto.subtle.generateKey(algorithm, true, [
    "sign",
    "verify",
  ]);
  return {
    spki: await crypto.subtle.exportKey("spki", publicKey),
    point: new Uint8Array(await crypto.subtle.exportKey("raw", publicKey)),
  };
}

describe("readPasskeyPublicKey", () => {
  it("compresses a P-256 key", async () => {
    const { spki, point } = await exportKey({
      name: "ECDSA",
      namedCurve: "P-256",
    });

    expect(readPasskeyPublicKey({ getPublicKey: () => spki })).toEqual(
      p256.Point.fromBytes(point).toBytes(true),
    );
  });

  it("refuses a key of another curve", async () => {
    const { spki } = await exportKey({ name: "ECDSA", namedCurve: "P-384" });

    expect(readPasskeyPublicKey({ getPublicKey: () => spki })).toBeUndefined();
  });

  it("refuses a point that isn't on the curve", async () => {
    const { spki } = await exportKey({ name: "ECDSA", namedCurve: "P-256" });
    const broken = new Uint8Array(spki).fill(1, 30);

    expect(
      readPasskeyPublicKey({ getPublicKey: () => broken.buffer }),
    ).toBeUndefined();
  });

  it("refuses a key the browser can't read", () => {
    expect(readPasskeyPublicKey({ getPublicKey: () => null })).toBeUndefined();
  });
});

describe("the WebAuthn payload", () => {
  it("has Swig's layout for the browser's own JSON", () => {
    const payload = encodeWebAuthnPayload({
      authenticatorData,
      clientDataJson,
    });

    expect(payload).toEqual(
      new Uint8Array(
        [2, 0, 37, 0, ...authenticatorData, 23, 0].concat([...clientDataJson]),
      ),
    );
    expect(decodeWebAuthnPayload(payload)).toEqual({
      authenticatorData,
      clientDataJson,
    });
  });

  it("refuses the kind that rebuilds the JSON", () => {
    const payload = encodeWebAuthnPayload({
      authenticatorData,
      clientDataJson,
    });
    payload[0] = 1;

    expect(() => decodeWebAuthnPayload(payload)).toThrow(
      "Unexpected WebAuthn payload kind: 1",
    );
  });

  it.each([
    ["too much authenticator data", new Uint8Array(196), clientDataJson],
    ["no client data", authenticatorData, new Uint8Array()],
    ["too much client data", authenticatorData, new Uint8Array(1025)],
  ])("refuses %s, as Swig does", (_, authenticator, clientData) => {
    expect(() =>
      encodeWebAuthnPayload({
        authenticatorData: authenticator,
        clientDataJson: clientData,
      }),
    ).toThrow(RangeError);
  });
});
