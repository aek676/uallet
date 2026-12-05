import {
  type Address,
  address,
  type Signature,
  signature,
  stringifiedBigInt,
  stringifiedNumber,
  type TokenBalance,
} from "@solana/kit";

import type { PaymentTransaction } from "@repo/payments/validate-payment";

import paymentOneEurcJson from "../fixtures/payment-1-eurc.json";
import paymentCreatesAccountJson from "../fixtures/payment-creates-account.json";
import paymentJson from "../fixtures/payment.json";

/** Real devnet payments from the wallet app to the merchant app. */
const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");

type FixtureJson = typeof paymentJson;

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
function load({ meta, transaction }: FixtureJson): PaymentTransaction {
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

function referencesOf(json: FixtureJson): [Address, ...Address[]] {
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
