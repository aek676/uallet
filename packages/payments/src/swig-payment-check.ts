import { p256 } from "@noble/curves/nist.js";
import {
  type Address,
  blockhash,
  getBase64Decoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getU16Decoder,
  getU32Decoder,
  getU64Decoder,
  type ReadonlyUint8Array,
  type Transaction,
} from "@solana/kit";

import type { Token } from "./config";
import type { TransferRequest } from "./solana-pay";
import { buildSwigPaymentTransaction, type SwigWallet } from "./swig-payment";
import {
  decodeWebAuthnPayload,
  getSignedMessage,
  type PasskeyAssertion,
  readSecp256r1Signature,
} from "./webauthn";

/** For how many slots after the signed one Swig accepts a passkey's signature. */
export const SWIG_SIGNATURE_MAX_AGE = 2_000n;

export type SwigPaymentProblem =
  /** Not a v1 transaction with a passkey's signature where a payment has it. */
  | "unreadable"
  /** Any difference with the payment of this charge from this wallet. */
  | "not-this-payment"
  /** Being in an instruction would give the payment power over its SOL. */
  | "fee-payer-in-instruction"
  /** Signed too many slots ago, or for a slot that hasn't come. */
  | "expired"
  /** Already used, or signed for a later payment. */
  | "wrong-counter"
  /** The passkey didn't sign this payment. */
  | "invalid-signature";

export interface SwigPaymentExpectation {
  /** The stored charge, never what the wallet sent. */
  request: TransferRequest;
  /** As it is on-chain now. */
  wallet: SwigWallet;
  feePayer: Address;
  token: Pick<Token, "mint" | "decimals" | "programAddress">;
  currentSlot: bigint;
}

/**
 * What the passkey signed. It doesn't cover the blockhash: the same payment can
 * be built again with a newer one, without asking for the passkey, until
 * `slot` is too old. Swig accepts its counter once, so it's charged once.
 */
export interface SignedSwigPayment {
  slot: bigint;
  assertion: PasskeyAssertion;
}

export type SwigPaymentCheck =
  | {
      ok: true;
      /** Built here, not the received one: the only thing the fee payer signs. */
      transaction: Transaction;
      payment: SignedSwigPayment;
    }
  | { ok: false; problem: SwigPaymentProblem };

// `SignV2`'s data: discriminator (u16), length of the inner instructions (u16),
// role (u32), the inner instructions and the authority payload: slot (u64),
// counter (u32), index of the instructions sysvar (u8), 4 unused bytes and the
// passkey's answer.
const INNER_LENGTH_OFFSET = 2;
const INNER_OFFSET = 8;
const COUNTER_OFFSET = 8;
const WEBAUTHN_OFFSET = 17;

function readSignV2(data: ReadonlyUint8Array) {
  const authority =
    INNER_OFFSET + getU16Decoder().decode(data, INNER_LENGTH_OFFSET);
  return {
    slot: getU64Decoder().decode(data, authority),
    counter: getU32Decoder().decode(data, authority + COUNTER_OFFSET),
    answer: decodeWebAuthnPayload(data.slice(authority + WEBAUTHN_OFFSET)),
  };
}

function read(bytes: ReadonlyUint8Array) {
  const { messageBytes } = getTransactionDecoder().decode(bytes);
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  if (message.version !== 1) throw new Error("Not a v1 transaction");
  const [secp256r1, signV2] = message.instructionPayloads;
  if (secp256r1 === undefined || signV2 === undefined) {
    throw new Error("Not a Swig payment's instructions");
  }
  const { slot, counter, answer } = readSignV2(signV2.instructionData);
  return {
    messageBytes,
    blockhash: blockhash(message.lifetimeToken),
    slot,
    counter,
    assertion: {
      ...answer,
      signature: readSecp256r1Signature(secp256r1.instructionData),
    },
  };
}

function tryRead(bytes: ReadonlyUint8Array) {
  try {
    return read(bytes);
  } catch {
    return null;
  }
}

const FEE_PAYER_INDEX = 0;

function usesFeePayer(messageBytes: ReadonlyUint8Array): boolean {
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  if (message.version !== 1) throw new Error("Not a v1 transaction");
  return (
    message.instructionHeaders.some(
      ({ programAccountIndex }) => programAccountIndex === FEE_PAYER_INDEX,
    ) ||
    message.instructionPayloads.some(({ instructionAccountIndices }) =>
      instructionAccountIndices.includes(FEE_PAYER_INDEX),
    )
  );
}

function bytesEqual(a: ReadonlyUint8Array, b: ReadonlyUint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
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
async function isSignedBy(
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

/**
 * Checks a payment built by a wallet before the fee payer signs it. It takes
 * from `bytes` only what the passkey signed and the blockhash, builds the
 * payment of the stored charge with them and compares the bytes, so anything
 * else in them is refused.
 *
 * It can't see the chain: a wallet without enough balance or allowance passes.
 */
export async function checkSwigPayment(
  bytes: ReadonlyUint8Array,
  { request, wallet, feePayer, token, currentSlot }: SwigPaymentExpectation,
): Promise<SwigPaymentCheck> {
  const received = tryRead(bytes);
  if (received === null) return { ok: false, problem: "unreadable" };
  const { slot, counter, assertion } = received;

  let challenge: ReadonlyUint8Array = new Uint8Array();
  const { messageBytes, signatures } = await buildSwigPaymentTransaction({
    request,
    // The received counter, so a wrong one isn't reported as another payment.
    wallet: { ...wallet, counter: counter - 1 },
    slot,
    token,
    feePayer,
    // The height isn't in the bytes, and isn't returned.
    lifetime: { blockhash: received.blockhash, lastValidBlockHeight: 0n },
    sign: (expected) => {
      challenge = expected;
      return Promise.resolve(assertion);
    },
  });

  if (!bytesEqual(received.messageBytes, messageBytes)) {
    return { ok: false, problem: "not-this-payment" };
  }
  if (usesFeePayer(messageBytes)) {
    return { ok: false, problem: "fee-payer-in-instruction" };
  }
  if (slot > currentSlot || currentSlot - slot > SWIG_SIGNATURE_MAX_AGE) {
    return { ok: false, problem: "expired" };
  }
  if (counter !== wallet.counter + 1) {
    return { ok: false, problem: "wrong-counter" };
  }
  if (!(await isSignedBy(wallet.passkey, challenge, assertion))) {
    return { ok: false, problem: "invalid-signature" };
  }
  return {
    ok: true,
    transaction: { messageBytes, signatures },
    payment: { slot, assertion },
  };
}
