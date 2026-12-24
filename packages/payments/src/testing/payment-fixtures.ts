import {
  type Address,
  address,
  blockhash,
  getBase64Encoder,
  type ReadonlyUint8Array,
  type Signature,
  signature,
  stringifiedBigInt,
  stringifiedNumber,
  type TokenBalance,
} from "@solana/kit";

import {
  EURC,
  TOKEN_2022_PROGRAM_ADDRESS,
  type Token,
} from "@repo/payments/config";
import type { SwigWallet } from "@repo/payments/swig-payment";
import type { PaymentTransaction } from "@repo/payments/validate-payment";
import {
  type PasskeyAssertion,
  readPasskeyAssertion,
} from "@repo/payments/webauthn";

import passkeyPaymentsJson from "../fixtures/passkey-payments.json";
import paymentOneEurcJson from "../fixtures/payment-1-eurc.json";
import paymentCreatesAccountJson from "../fixtures/payment-creates-account.json";
import paymentSwigJson from "../fixtures/payment-swig.json";
import paymentJson from "../fixtures/payment.json";
import swigDevnetPaymentsJson from "../fixtures/swig-devnet-payments.json";

/** Real devnet payments from the wallet app to the merchant app. */
const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");

type BalanceJson = (typeof paymentJson)["meta"]["preTokenBalances"][number];

type FixtureJson = Omit<typeof paymentJson, "meta"> & {
  meta: Omit<
    (typeof paymentJson)["meta"],
    "preTokenBalances" | "postTokenBalances"
  > &
    Record<
      "preTokenBalances" | "postTokenBalances",
      (Omit<BalanceJson, "uiTokenAmount"> & {
        // The RPC gives `null` for an empty account.
        uiTokenAmount: Omit<BalanceJson["uiTokenAmount"], "uiAmount"> & {
          uiAmount: number | null;
        };
      })[]
    >;
};

/** A real payment, as the API checks a reported transaction. */
export interface PaymentFixture {
  /** The transaction the RPC serves at `finalized`, with its block's time. */
  transaction: PaymentTransaction & { blockTime: bigint | null };
  signature: Signature;
  /** The charge references it mentions: at least one, as a payment has. */
  reference: [Address, ...Address[]];
  /** What the merchant received, in base units. */
  amount: bigint;
  recipient: Address;
}

function tokenBalance(
  json: FixtureJson["meta"]["preTokenBalances"][number],
): TokenBalance {
  return {
    ...json,
    mint: address(json.mint),
    owner: address(json.owner),
    programId: address(json.programId),
    uiTokenAmount: {
      ...json.uiTokenAmount,
      amount: stringifiedBigInt(json.uiTokenAmount.amount),
      uiAmountString: stringifiedNumber(json.uiTokenAmount.uiAmountString),
    },
  };
}

/** Parses the plain strings of a JSON fixture into Kit's branded types. */
function load({
  meta,
  transaction,
}: Pick<FixtureJson, "meta" | "transaction">): PaymentTransaction {
  return {
    meta: {
      ...meta,
      preTokenBalances: meta.preTokenBalances.map(tokenBalance),
      postTokenBalances: meta.postTokenBalances.map(tokenBalance),
    },
    transaction: {
      message: {
        accountKeys: transaction.message.accountKeys.map((key) => address(key)),
      },
    },
  };
}

function referencesOf(
  json: Pick<FixtureJson, "reference">,
): [Address, ...Address[]] {
  const [first, ...rest] = json.reference.map((key) => address(key));
  if (first === undefined) {
    throw new Error("The payment fixture has no reference");
  }
  return [first, ...rest];
}

function fixture(
  json: FixtureJson,
  { blockTime, amount }: { blockTime: bigint; amount: bigint },
): PaymentFixture {
  return {
    transaction: { ...load(json), blockTime },
    signature: signature(json.signature),
    reference: referencesOf(json),
    amount,
    recipient: MERCHANT,
  };
}

/** 0.01 EURC, with the merchant's token account already created. */
export const paymentFixture = fixture(paymentJson, {
  // The fixtures' real block times on devnet.
  blockTime: 1_794_175_147n,
  amount: 10_000n,
});

/** 0.01 EURC: the payment that created the merchant's token account. */
export const paymentCreatesAccountFixture = fixture(paymentCreatesAccountJson, {
  blockTime: 1_794_166_367n,
  amount: 10_000n,
});

/** 1 EURC. */
export const paymentOneEurcFixture = fixture(paymentOneEurcJson, {
  blockTime: 1_794_177_429n,
  amount: 1_000_000n,
});

/** A payment from a Swig wallet, with what its passkey signed. */
export interface SwigPaymentFixture extends PaymentFixture {
  token: Token;
  feePayer: Address;
  blockhash: ReturnType<typeof blockhash>;
  /** As it was before the payment. */
  wallet: SwigWallet;
  signedSlot: bigint;
  landedSlot: bigint;
  assertion: PasskeyAssertion;
}

function fromBase64(value: string) {
  return getBase64Encoder().encode(value);
}

/**
 * 1.20 of a Token-2022 test token on devnet, from the spike of #52. It was sent
 * with Swig's other WebAuthn payload, which leaves the client data out:
 * `clientDataJson` is rebuilt from it, and the passkey's signature covers it.
 */
export const paymentSwigFixture: SwigPaymentFixture = {
  transaction: { ...load(paymentSwigJson), blockTime: 1_797_530_132n },
  signature: signature(paymentSwigJson.signature),
  reference: referencesOf(paymentSwigJson),
  amount: 1_200_000n,
  recipient: address(paymentSwigJson.recipient),
  token: {
    mint: address(paymentSwigJson.mint),
    decimals: 6,
    symbol: "TEST",
    programAddress: TOKEN_2022_PROGRAM_ADDRESS,
  },
  feePayer: address(paymentSwigJson.feePayer),
  blockhash: blockhash(paymentSwigJson.blockhash),
  wallet: {
    config: address(paymentSwigJson.wallet.config),
    passkey: fromBase64(paymentSwigJson.wallet.passkey),
    counter: paymentSwigJson.wallet.counter,
  },
  signedSlot: BigInt(paymentSwigJson.passkey.signedSlot),
  landedSlot: BigInt(paymentSwigJson.slot),
  assertion: {
    authenticatorData: fromBase64(paymentSwigJson.passkey.authenticatorData),
    clientDataJson: new TextEncoder().encode(
      paymentSwigJson.passkey.clientDataJson,
    ),
    signature: fromBase64(paymentSwigJson.passkey.signature),
  },
};

/**
 * 0.01 EURC each, signed on an iPhone and built by `buildSwigPaymentTransaction`.
 * `response` is what Safari returned; the iCloud Keychain's signature has a
 * high `s`. They landed on a local fork of devnet (Surfpool), with its Swig
 * program, so there's no transaction to look up: `message` is what was sent.
 */
export const passkeyPaymentFixtures = passkeyPaymentsJson.map((json) => ({
  passkey: json.passkey,
  request: {
    recipient: MERCHANT,
    amount: 10_000n,
    splToken: EURC.mint,
    reference: json.reference.map((key) => address(key)),
  },
  token: EURC,
  feePayer: address(json.feePayer),
  blockhash: blockhash(json.blockhash),
  wallet: {
    config: address(json.config),
    passkey: fromBase64(json.publicKey),
    counter: 0,
  },
  signedSlot: BigInt(json.signedSlot),
  assertion: readPasskeyAssertion({
    authenticatorData: new Uint8Array(
      fromBase64(json.response.authenticatorData),
    ).buffer,
    clientDataJSON: new Uint8Array(fromBase64(json.response.clientDataJSON))
      .buffer,
    signature: new Uint8Array(fromBase64(json.response.signature)).buffer,
  }),
  message: fromBase64(json.message),
}));

/**
 * 1.20 of a Token-2022 test token each, on devnet, built by
 * `buildSwigPaymentTransaction` and signed by a real passkey. `message` is what
 * landed, as the RPC serves it.
 */
export const swigDevnetPaymentFixtures = swigDevnetPaymentsJson.map(
  (
    json,
  ): SwigPaymentFixture & { passkey: string; message: ReadonlyUint8Array } => ({
    passkey: json.passkey,
    transaction: { ...load(json), blockTime: BigInt(json.blockTime) },
    signature: signature(json.signature),
    reference: referencesOf(json),
    amount: 1_200_000n,
    recipient: address(json.recipient),
    token: {
      mint: address(json.mint),
      decimals: 6,
      symbol: "TEST",
      programAddress: TOKEN_2022_PROGRAM_ADDRESS,
    },
    feePayer: address(json.feePayer),
    blockhash: blockhash(json.blockhash),
    wallet: {
      config: address(json.wallet.config),
      passkey: fromBase64(json.wallet.passkey),
      counter: json.wallet.counter,
    },
    signedSlot: BigInt(json.signedSlot),
    landedSlot: BigInt(json.slot),
    assertion: {
      authenticatorData: fromBase64(json.assertion.authenticatorData),
      clientDataJson: fromBase64(json.assertion.clientDataJson),
      signature: fromBase64(json.assertion.signature),
    },
    message: fromBase64(json.message),
  }),
);
