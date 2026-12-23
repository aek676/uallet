import { p256 } from "@noble/curves/nist.js";
import { getCreateAssociatedTokenIdempotentInstruction } from "@solana-program/token";
import {
  type Address,
  appendTransactionMessageInstructions,
  type BlockhashLifetimeConstraint,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  pipe,
  type ReadonlyUint8Array,
  setTransactionMessageConfig,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import {
  Actions,
  createEd25519AuthorityInfo,
  createSecp256r1AuthorityInfo,
  getCreateSwigInstructionContext,
  Secp256r1Instruction,
} from "@swig-wallet/lib";

import { toBaseUnits } from "./amount";
import { GUARDIAN, SPENDING_LIMIT, type Token } from "./config";
import { fromSwigInstruction } from "./swig-instruction";
import {
  getSwigConfigAddress,
  getSwigWalletAddress,
  PASSKEY_ROLE_ID,
  type SignWithPasskey,
} from "./swig-payment";
import { SWIG_SIGNATURE_MAX_AGE } from "./swig-payment-check";
import { getGuardianActions } from "./swig-wallet";
import { getAssociatedTokenAddress } from "./token-account";
import {
  encodeWebAuthnPayload,
  getSignedMessage,
  isSignedBy,
  isUserVerified,
  type PasskeyAssertion,
} from "./webauthn";

/**
 * Measured by simulating on devnet (December 2026): 33,000 to 43,000 compute
 * units, which change with the PDAs' bump searches, and 700 KB of accounts with
 * EURC, in 1,146 bytes, for 0.0022 SOL. A v1 transaction has no defaults; the
 * room is for longer searches, a Token-2022 token and upgrades of the programs,
 * which are nearly all of those bytes.
 */
export const SWIG_WALLET_CREATION_LIMITS = {
  computeUnitLimit: 150_000,
  loadedAccountsDataSizeLimit: 2 * 1024 * 1024,
};

/**
 * Slots before the signature expires in which it isn't accepted any more, so
 * it doesn't expire while it's being sent: a blockhash's lifetime.
 */
export const SWIG_WALLET_CREATION_SEND_MARGIN = 150n;

export interface SwigGuardianSigningInput {
  /** The wallet's account, `getSwigConfigAddress` of its id. */
  config: Address;
  feePayer: Address;
  /** The passkey's compressed public key, 33 bytes. */
  passkey: ReadonlyUint8Array;
  /** A recent slot: the signature is valid for the next 2,000. */
  slot: bigint;
  sign: SignWithPasskey;
  guardian?: Address;
}

/**
 * The check of the passkey's signature and Swig's `AddAuthorityV1`, which adds
 * the guardian. Not `getAddAuthorityInstructions`: the SDK gives `ProgramAll`
 * to a role without a program permission.
 */
async function buildGuardianInstructions({
  config,
  feePayer,
  passkey,
  slot,
  sign,
  guardian = GUARDIAN,
}: SwigGuardianSigningInput) {
  const actions = getGuardianActions();
  const authority = createEd25519AuthorityInfo(guardian);
  const { preInstructions, swigInstruction } =
    await Secp256r1Instruction.addAuthorityV1Instruction(
      { payer: feePayer, swig: config },
      {
        actingRoleId: PASSKEY_ROLE_ID,
        actions: actions.bytes(),
        authorityData: new Uint8Array(passkey),
        newAuthorityData: authority.data,
        newAuthorityType: authority.type,
        noOfActions: actions.count,
      },
      {
        currentSlot: slot,
        // The first signature of a new wallet.
        odometer: 1,
        signingFn: async (challenge) => {
          const assertion = await sign(challenge);
          return {
            signature: new Uint8Array(assertion.signature),
            prefix: encodeWebAuthnPayload(assertion),
            message: await getSignedMessage(assertion),
          };
        },
      },
    );
  return [...(preInstructions ?? []), swigInstruction].map((instruction) =>
    fromSwigInstruction(instruction, { payer: feePayer }),
  );
}

/**
 * The passkey's answer that adds the guardian to a new wallet: what the app
 * asks of it, once. It works the challenge out itself, so the passkey never
 * signs bytes given by the API.
 */
export async function signGuardian(
  input: SwigGuardianSigningInput,
): Promise<PasskeyAssertion> {
  let answer: PasskeyAssertion | undefined;
  await buildGuardianInstructions({
    ...input,
    sign: async (challenge) => {
      answer = await input.sign(challenge);
      return answer;
    },
  });
  if (answer === undefined) throw new Error("The passkey wasn't asked to sign");
  return answer;
}

export interface SwigWalletCreationInput {
  /** The 32 secret bytes the wallet's addresses come from. */
  id: ReadonlyUint8Array;
  feePayer: Address;
  /** The passkey's compressed public key, 33 bytes. */
  passkey: ReadonlyUint8Array;
  /** The one the passkey signed. */
  slot: bigint;
  /** `signGuardian`'s. */
  assertion: PasskeyAssertion;
  token: Pick<Token, "mint" | "decimals" | "programAddress">;
  lifetime: BlockhashLifetimeConstraint;
  guardian?: Address;
}

/**
 * What the passkey can do: pay with the token, up to `SPENDING_LIMIT`, and
 * manage the wallet's roles.
 */
function getPasskeyActions({
  mint,
  decimals,
  programAddress,
}: SwigWalletCreationInput["token"]): Actions {
  return Actions.set()
    .manageAuthority()
    .programLimit({ programId: programAddress })
    .tokenRecurringLimit({
      mint,
      recurringAmount: toBaseUnits(SPENDING_LIMIT.amount, decimals),
      window: SPENDING_LIMIT.windowSlots,
    })
    .get();
}

async function build(input: SwigWalletCreationInput) {
  const { id, feePayer, passkey, slot, assertion, token, guardian } = input;
  const config = await getSwigConfigAddress(id);
  const wallet = await getSwigWalletAddress(config);

  const create = await getCreateSwigInstructionContext({
    payer: feePayer,
    id: new Uint8Array(id),
    actions: getPasskeyActions(token),
    authorityInfo: createSecp256r1AuthorityInfo(new Uint8Array(passkey)),
  });
  const tokenAccount = getCreateAssociatedTokenIdempotentInstruction({
    payer: createNoopSigner(feePayer),
    ata: await getAssociatedTokenAddress(wallet, token),
    owner: wallet,
    mint: token.mint,
    tokenProgram: token.programAddress,
  });

  let challenge: ReadonlyUint8Array = new Uint8Array();
  const addGuardian = await buildGuardianInstructions({
    config,
    feePayer,
    passkey,
    slot,
    guardian,
    sign: (expected) => {
      challenge = expected;
      return Promise.resolve(assertion);
    },
  });

  const instructions = [
    fromSwigInstruction(create.swigInstruction, { payer: feePayer }),
    tokenAccount,
    ...addGuardian,
  ];
  const transaction = compileTransaction(
    pipe(
      createTransactionMessage({ version: 1 }),
      (message) => setTransactionMessageFeePayer(feePayer, message),
      (message) =>
        setTransactionMessageLifetimeUsingBlockhash(input.lifetime, message),
      (message) =>
        setTransactionMessageConfig(SWIG_WALLET_CREATION_LIMITS, message),
      (message) => appendTransactionMessageInstructions(instructions, message),
    ),
  );
  return { transaction, challenge };
}

/**
 * The transaction that creates a passkey wallet, compiled and unsigned: v1,
 * with the fee payer as its only signer. It creates the Swig wallet with the
 * passkey, its token account, and adds the guardian with the passkey's answer.
 *
 * The answer only covers the last part: nothing but the fee payer signs what
 * the passkey is allowed to do. It doesn't check the answer:
 * `checkSwigWalletCreation` does.
 */
export async function buildSwigWalletCreation(input: SwigWalletCreationInput) {
  const { transaction } = await build(input);
  return transaction;
}

export type SwigWalletCreationTransaction = Awaited<
  ReturnType<typeof buildSwigWalletCreation>
>;

export type SwigWalletCreationProblem =
  /** Not a compressed P-256 public key. */
  | "invalid-passkey"
  /** The passkey didn't sign this wallet's guardian, or Swig can't take it. */
  | "invalid-signature"
  /** The passkey didn't ask for the fingerprint, face or PIN. */
  | "user-not-verified"
  /** Signed for a slot that hasn't come, or that our RPC hasn't seen yet. */
  | "not-yet-valid"
  /** Signed too many slots ago: the passkey has to sign again. */
  | "expired";

export type SwigWalletCreationCheck =
  | { ok: true; transaction: SwigWalletCreationTransaction }
  | { ok: false; problem: SwigWalletCreationProblem };

function isPasskey(bytes: ReadonlyUint8Array): boolean {
  if (bytes.length !== 33) return false;
  try {
    p256.Point.fromBytes(new Uint8Array(bytes)).assertValidity();
    return true;
  } catch {
    return false;
  }
}

/** Whether Swig's instructions can carry the answer, without cutting it. */
function fits(assertion: PasskeyAssertion): boolean {
  if (assertion.signature.length !== 64) return false;
  try {
    encodeWebAuthnPayload(assertion);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks what a wallet app sent before the fee payer pays for its wallet, and
 * returns the transaction to sign. `passkey`, `slot` and `assertion` can be
 * anything; the rest is the API's own.
 */
export async function checkSwigWalletCreation({
  currentSlot,
  ...input
}: SwigWalletCreationInput & {
  currentSlot: bigint;
}): Promise<SwigWalletCreationCheck> {
  const { passkey, slot, assertion } = input;
  if (!isPasskey(passkey)) return { ok: false, problem: "invalid-passkey" };
  if (!fits(assertion)) return { ok: false, problem: "invalid-signature" };

  const { transaction, challenge } = await build(input);
  if (!(await isSignedBy(passkey, challenge, assertion))) {
    return { ok: false, problem: "invalid-signature" };
  }
  if (!isUserVerified(assertion)) {
    return { ok: false, problem: "user-not-verified" };
  }
  if (slot > currentSlot) return { ok: false, problem: "not-yet-valid" };
  // A negative slot would be signed as another one: they're written as u64.
  const maxAge = SWIG_SIGNATURE_MAX_AGE - SWIG_WALLET_CREATION_SEND_MARGIN;
  if (slot < 0n || currentSlot - slot > maxAge) {
    return { ok: false, problem: "expired" };
  }
  return { ok: true, transaction };
}
