import { p256 } from "@noble/curves/nist.js";
import {
  addCodecSizePrefix,
  fixDecoderSize,
  getBase64Decoder,
  getBytesCodec,
  getBytesDecoder,
  getStructCodec,
  getU16Codec,
  type ReadonlyUint8Array,
} from "@solana/kit";

/** What a passkey answers to a WebAuthn request, with its signature as Solana takes it. */
export interface PasskeyAssertion {
  authenticatorData: ReadonlyUint8Array;
  /** The JSON the browser wrote and the passkey signed, byte for byte. */
  clientDataJson: ReadonlyUint8Array;
  /** 64 bytes, `r` then `s`, with the low `s` Solana requires. */
  signature: ReadonlyUint8Array;
}

function toLowS(signature: InstanceType<typeof p256.Signature>) {
  return signature.hasHighS()
    ? new p256.Signature(signature.r, p256.Point.Fn.neg(signature.s))
    : signature;
}

/**
 * The assertion in a browser's `AuthenticatorAssertionResponse`. WebAuthn
 * signatures come in DER and about half of them with a high `s`, which
 * Solana's secp256r1 program refuses: this converts both.
 */
export function readPasskeyAssertion(
  response: Pick<
    AuthenticatorAssertionResponse,
    "authenticatorData" | "clientDataJSON" | "signature"
  >,
): PasskeyAssertion {
  const signature = p256.Signature.fromBytes(
    new Uint8Array(response.signature),
    "der",
  );
  return {
    authenticatorData: new Uint8Array(response.authenticatorData),
    clientDataJson: new Uint8Array(response.clientDataJSON),
    signature: toLowS(signature).toBytes("compact"),
  };
}

/**
 * Swig's `WebAuthnRawClientDataJson`: the program reads the challenge from the
 * browser's own JSON. The other kind, the only one the SDK writes, rebuilds
 * the JSON from four known fields, so a browser that adds one can't pay.
 */
const RAW_CLIENT_DATA_JSON = 2;

// The program's limits, in bytes.
const MAX_AUTHENTICATOR_DATA = 195;
const MAX_CLIENT_DATA_JSON = 1024;

const webAuthnPayloadCodec = getStructCodec([
  ["kind", getU16Codec()],
  ["authenticatorData", addCodecSizePrefix(getBytesCodec(), getU16Codec())],
  ["clientDataJson", addCodecSizePrefix(getBytesCodec(), getU16Codec())],
]);

function assertWithinLimits({
  authenticatorData,
  clientDataJson,
}: Omit<PasskeyAssertion, "signature">) {
  if (
    authenticatorData.length > MAX_AUTHENTICATOR_DATA ||
    clientDataJson.length === 0 ||
    clientDataJson.length > MAX_CLIENT_DATA_JSON
  ) {
    throw new RangeError(
      `Swig can't take this passkey's answer: ${authenticatorData.length} bytes of authenticator data and ${clientDataJson.length} of client data`,
    );
  }
}

/** The part of Swig's authority payload that carries the passkey's answer. */
export function encodeWebAuthnPayload(
  assertion: Omit<PasskeyAssertion, "signature">,
): Uint8Array {
  assertWithinLimits(assertion);
  return new Uint8Array(
    webAuthnPayloadCodec.encode({
      kind: RAW_CLIENT_DATA_JSON,
      authenticatorData: assertion.authenticatorData,
      clientDataJson: assertion.clientDataJson,
    }),
  );
}

/** Throws with anything `encodeWebAuthnPayload` doesn't write. */
export function decodeWebAuthnPayload(
  payload: ReadonlyUint8Array,
): Omit<PasskeyAssertion, "signature"> {
  const { kind, authenticatorData, clientDataJson } =
    webAuthnPayloadCodec.decode(payload);
  if (kind !== RAW_CLIENT_DATA_JSON) {
    throw new Error(`Unexpected WebAuthn payload kind: ${kind}`);
  }
  assertWithinLimits({ authenticatorData, clientDataJson });
  return { authenticatorData, clientDataJson };
}

const SHA256_SIZE = 32;

// Authenticator data starts with the domain's SHA-256, then a byte of flags.
const FLAGS_OFFSET = SHA256_SIZE;
const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;

/**
 * Whether the passkey asked for the fingerprint, face or PIN, not only for a
 * touch. It's optional in WebAuthn, and Swig doesn't look at it.
 */
export function isUserVerified({
  authenticatorData,
}: Pick<PasskeyAssertion, "authenticatorData">): boolean {
  const flags = authenticatorData[FLAGS_OFFSET] ?? 0;
  return (flags & USER_PRESENT) !== 0 && (flags & USER_VERIFIED) !== 0;
}

/** The bytes a passkey signs: its authenticator data, then the client data's SHA-256. */
export async function getSignedMessage({
  authenticatorData,
  clientDataJson,
}: Omit<PasskeyAssertion, "signature">): Promise<Uint8Array> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(clientDataJson),
  );
  const message = new Uint8Array(authenticatorData.length + SHA256_SIZE);
  message.set(authenticatorData);
  message.set(new Uint8Array(hash), authenticatorData.length);
  return message;
}

function toBase64Url(bytes: ReadonlyUint8Array): string {
  return getBase64Decoder()
    .decode(bytes)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function readClientData(json: ReadonlyUint8Array): unknown {
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(json)),
    );
  } catch {
    return null;
  }
}

/**
 * Whether `passkey` signed `challenge` with this assertion. The origin isn't
 * checked: the browser only lets our domain use the passkey, and Swig doesn't
 * look at it either.
 */
export async function isSignedBy(
  passkey: ReadonlyUint8Array,
  challenge: ReadonlyUint8Array,
  assertion: PasskeyAssertion,
): Promise<boolean> {
  const clientData = readClientData(assertion.clientDataJson);
  if (
    typeof clientData !== "object" ||
    clientData === null ||
    !("type" in clientData) ||
    clientData.type !== "webauthn.get" ||
    !("challenge" in clientData) ||
    clientData.challenge !== toBase64Url(challenge)
  ) {
    return false;
  }
  return p256.verify(
    new Uint8Array(assertion.signature),
    await getSignedMessage(assertion),
    new Uint8Array(passkey),
    { lowS: true },
  );
}

// secp256r1 instruction: one signature's offsets (16 bytes), the compressed
// public key (33), the signature (64), the message.
const SIGNATURE_OFFSET = 16 + 33;
const SIGNATURE_SIZE = 64;

/** The signature inside a secp256r1 instruction as Swig's SDK writes it. */
export function readSecp256r1Signature(
  instructionData: ReadonlyUint8Array,
): ReadonlyUint8Array {
  return fixDecoderSize(getBytesDecoder(), SIGNATURE_SIZE).decode(
    instructionData,
    SIGNATURE_OFFSET,
  );
}
