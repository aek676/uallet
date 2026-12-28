import {
  type Address,
  address,
  appendTransactionMessageInstructions,
  type BlockhashLifetimeConstraint,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Instruction,
  pipe,
  type ReadonlyUint8Array,
  setTransactionMessageConfig,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import { Secp256r1Instruction, type SigningFn } from "@swig-wallet/lib";

import type { Token } from "./config";
import type { TransferRequest } from "./solana-pay";
import { fromSwigInstruction, toSwigInstruction } from "./swig-instruction";
import { buildPaymentInstructions } from "./transfer";
import {
  encodeWebAuthnPayload,
  getSignedMessage,
  type PasskeyAssertion,
} from "./webauthn";

export const SWIG_PROGRAM_ADDRESS = address(
  "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB",
);

export const SECP256R1_PROGRAM_ADDRESS = address(
  "Secp256r1SigVerify1111111111111111111111111",
);

/** The role of a wallet's passkey: the first one, created with the wallet. */
export const PASSKEY_ROLE_ID = 0;

/**
 * A v1 transaction has no defaults: without them it gets zero compute units
 * and zero bytes of accounts, and fails. A payment takes about 12,000 units
 * and 590 KB with EURC, and 14,200 and 1.1 MB with Token-2022; nearly all of
 * the bytes are the programs, so the room is for their upgrades.
 */
export const SWIG_PAYMENT_LIMITS = {
  computeUnitLimit: 50_000,
  loadedAccountsDataSizeLimit: 2 * 1024 * 1024,
};

export interface SwigWallet {
  /**
   * The account that holds the wallet's roles. It isn't the wallet's address,
   * which owns the tokens: that's `getSwigWalletAddress`.
   */
  config: Address;
  /** The passkey's compressed public key, 33 bytes, as its role has it on-chain. */
  passkey: ReadonlyUint8Array;
  /** The last signature counter the wallet accepted, from the same role. */
  counter: number;
}

/**
 * The account that holds the roles of the wallet created with `id`, 32 bytes
 * chosen when it's created. Whoever knows the id can work the wallet out
 * without reading the chain: the API keeps ids secret for that reason.
 */
export async function getSwigConfigAddress(
  id: ReadonlyUint8Array,
): Promise<Address> {
  if (id.length !== 32) {
    throw new RangeError(`A Swig id is 32 bytes, got ${id.length}`);
  }
  const [config] = await getProgramDerivedAddress({
    programAddress: SWIG_PROGRAM_ADDRESS,
    seeds: ["swig", id],
  });
  return config;
}

/** The wallet's address: the owner of its token accounts. */
export async function getSwigWalletAddress(config: Address): Promise<Address> {
  const [wallet] = await getProgramDerivedAddress({
    programAddress: SWIG_PROGRAM_ADDRESS,
    seeds: ["swig-wallet-address", getAddressEncoder().encode(config)],
  });
  return wallet;
}

/**
 * Signs a 32-byte WebAuthn challenge with the wallet's passkey. It must ask for
 * `userVerification: "required"`: `checkSwigPayment` refuses anything less.
 */
export type SignWithPasskey = (
  challenge: Uint8Array,
) => Promise<PasskeyAssertion>;

/** `sign` as Swig's SDK calls it. */
export function toSwigSigningFn(sign: SignWithPasskey): SigningFn {
  return async (challenge) => {
    const assertion = await sign(challenge);
    return {
      signature: new Uint8Array(assertion.signature),
      prefix: encodeWebAuthnPayload(assertion),
      message: await getSignedMessage(assertion),
    };
  };
}

export interface SwigPaymentInstructionsInput {
  request: TransferRequest;
  wallet: SwigWallet;
  /** A recent slot: the signature is valid for the next 2,000. */
  slot: bigint;
  token: Pick<Token, "mint" | "decimals" | "programAddress">;
  sign: SignWithPasskey;
}

/**
 * Instructions to pay a charge from a Swig wallet: the check of the passkey's
 * signature, then Swig's `SignV2` with the same transfer as
 * `buildPaymentInstructions` inside. Swig reads the first from the second, so
 * they go together and in this order.
 *
 * The passkey signs the transfer, its accounts, the slot and the counter. It
 * doesn't sign the role, the fee payer or the blockhash.
 */
export async function buildSwigPaymentInstructions({
  request,
  wallet,
  slot,
  token,
  sign,
}: SwigPaymentInstructionsInput): Promise<Instruction[]> {
  const walletAddress = await getSwigWalletAddress(wallet.config);
  const transfer = await buildPaymentInstructions({
    request,
    authority: createNoopSigner(walletAddress),
    token,
  });

  const { preInstructions, swigInstruction } =
    await Secp256r1Instruction.signV2Instruction(
      { swig: wallet.config, swigSystemAddress: walletAddress },
      {
        authorityData: wallet.passkey,
        roleId: PASSKEY_ROLE_ID,
        innerInstructions: transfer.map(toSwigInstruction),
      },
      {
        currentSlot: slot,
        odometer: wallet.counter + 1,
        signingFn: toSwigSigningFn(sign),
      },
    );

  return [...preInstructions, swigInstruction].map((instruction) =>
    fromSwigInstruction(instruction),
  );
}

/** A v1 transaction, compiled and unsigned, with the fee payer as its only signer. */
export function compileSwigTransaction({
  feePayer,
  lifetime,
  limits,
  instructions,
}: {
  feePayer: Address;
  lifetime: BlockhashLifetimeConstraint;
  limits: typeof SWIG_PAYMENT_LIMITS;
  instructions: Instruction[];
}) {
  return compileTransaction(
    pipe(
      createTransactionMessage({ version: 1 }),
      (message) => setTransactionMessageFeePayer(feePayer, message),
      (message) =>
        setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
      (message) => setTransactionMessageConfig(limits, message),
      (message) => appendTransactionMessageInstructions(instructions, message),
    ),
  );
}

export interface SwigPaymentTransactionInput extends SwigPaymentInstructionsInput {
  feePayer: Address;
  lifetime: BlockhashLifetimeConstraint;
}

/**
 * The payment transaction from a Swig wallet, compiled and unsigned: v1, with
 * the fee payer as its only signer.
 *
 * The wallet builds it with its passkey, and the API builds it again from the
 * stored charge and that passkey's answer (`checkSwigPayment`): the same input
 * always gives the same bytes. Any change here reaches both, so deploy them
 * together.
 */
export async function buildSwigPaymentTransaction({
  feePayer,
  lifetime,
  ...input
}: SwigPaymentTransactionInput) {
  return compileSwigTransaction({
    feePayer,
    lifetime,
    limits: SWIG_PAYMENT_LIMITS,
    instructions: await buildSwigPaymentInstructions(input),
  });
}

export type SwigPaymentTransaction = Awaited<
  ReturnType<typeof buildSwigPaymentTransaction>
>;
