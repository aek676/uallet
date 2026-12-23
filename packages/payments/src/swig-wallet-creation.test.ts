import {
  address,
  blockhash,
  getAddressEncoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getU16Decoder,
  type ReadonlyUint8Array,
} from "@solana/kit";
import { Actions, Swig } from "@swig-wallet/lib";
import { describe, expect, it } from "vitest";

import { createSoftwarePasskey } from "@repo/payments/testing/software-passkey";

import { EURC, GUARDIAN, SPENDING_LIMIT } from "./config";
import landed from "./fixtures/swig-wallet-creation.json";
import fixtures from "./fixtures/swig-wallets.json";
import { createReference } from "./reference";
import {
  getSwigConfigAddress,
  getSwigWalletAddress,
  SECP256R1_PROGRAM_ADDRESS,
  SWIG_PROGRAM_ADDRESS,
} from "./swig-payment";
import { getGuardianActions } from "./swig-wallet";
import {
  buildSwigWalletCreation,
  checkSwigWalletCreation,
  signGuardian,
  SWIG_WALLET_CREATION_LIMITS,
  type SwigGuardianSigningInput,
  type SwigWalletCreationInput,
} from "./swig-wallet-creation";
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  getAssociatedTokenAddress,
} from "./token-account";
import type { PasskeyAssertion } from "./webauthn";

const id = Uint8Array.from({ length: 32 }, (_, i) => i);
const config = await getSwigConfigAddress(id);
const feePayer = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const passkey = createSoftwarePasskey();
const lifetime = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 1_000n,
};
const SIGNED_SLOT = 10_000n;

const signing: SwigGuardianSigningInput = {
  config,
  feePayer,
  passkey: passkey.publicKey,
  slot: SIGNED_SLOT,
  sign: passkey.sign,
};

async function creation(
  changes: Partial<SwigGuardianSigningInput> = {},
): Promise<SwigWalletCreationInput> {
  return {
    id,
    feePayer,
    passkey: passkey.publicKey,
    slot: changes.slot ?? SIGNED_SLOT,
    assertion: await signGuardian({ ...signing, ...changes }),
    token: EURC,
    lifetime,
  };
}

async function check(
  changes: Partial<SwigWalletCreationInput> & { currentSlot?: bigint } = {},
) {
  return checkSwigWalletCreation({
    ...(await creation()),
    currentSlot: SIGNED_SLOT + 10n,
    ...changes,
  });
}

function messageOf({ messageBytes }: { messageBytes: ReadonlyUint8Array }) {
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  if (message.version !== 1) throw new Error("Not a v1 transaction");
  return {
    ...message,
    instructions: message.instructionPayloads.map((payload, index) => ({
      program:
        message.staticAccounts[
          message.instructionHeaders[index]?.programAccountIndex ?? -1
        ],
      accounts: payload.instructionAccountIndices.map(
        (account) => message.staticAccounts[account],
      ),
      data: new Uint8Array(payload.instructionData),
    })),
  };
}

// `CreateV1`'s data: 40 bytes (the authority's length is the third u16), the
// authority and its actions. `AddAuthorityV1`'s: 16 bytes (the actions' length
// is the third u16), the new authority, its actions and the passkey's answer.
function createdActions(data: Uint8Array) {
  return data.slice(40 + getU16Decoder().decode(data, 4));
}

function addedActions(data: Uint8Array) {
  return data.slice(48, 48 + getU16Decoder().decode(data, 4));
}

function onChainActions(roleId: number) {
  const role = Swig.fromRawAccountData(
    address(fixtures.guarded.address),
    new Uint8Array(getBase64Encoder().encode(fixtures.guarded.data)),
  ).findRoleById(roleId);
  return role?.actions.bytes();
}

describe("buildSwigWalletCreation", () => {
  it("is v1 with its limits, and only the fee payer signs it", async () => {
    const transaction = await buildSwigWalletCreation(await creation());
    const message = messageOf(transaction);

    expect(message.header.numSignerAccounts).toBe(1);
    expect(message.configValues.map(({ value }) => value)).toEqual([
      SWIG_WALLET_CREATION_LIMITS.computeUnitLimit,
      SWIG_WALLET_CREATION_LIMITS.loadedAccountsDataSizeLimit,
    ]);
    expect(transaction.signatures).toEqual({ [feePayer]: null });
    expect(transaction.lifetimeConstraint).toEqual(lifetime);
  });

  it("creates the wallet and its token account, then adds the guardian", async () => {
    const { instructions } = messageOf(
      await buildSwigWalletCreation(await creation()),
    );
    const wallet = await getSwigWalletAddress(config);

    expect(instructions.map(({ program }) => program)).toEqual([
      SWIG_PROGRAM_ADDRESS,
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      SECP256R1_PROGRAM_ADDRESS,
      SWIG_PROGRAM_ADDRESS,
    ]);
    expect(instructions[0]?.accounts.slice(0, 3)).toEqual([
      config,
      feePayer,
      wallet,
    ]);
    // Idempotent: someone can create it first.
    expect(instructions[1]?.data).toEqual(new Uint8Array([1]));
    expect(instructions[1]?.accounts.slice(0, 4)).toEqual([
      feePayer,
      await getAssociatedTokenAddress(wallet, EURC),
      wallet,
      EURC.mint,
    ]);
    expect(instructions[3]?.accounts[0]).toBe(config);
  });

  it("gives the passkey's role the token and its limit", async () => {
    const { instructions } = messageOf(
      await buildSwigWalletCreation(await creation()),
    );
    const actions = createdActions(instructions[0]?.data ?? new Uint8Array());
    const expected = Actions.set()
      .manageAuthority()
      .programLimit({ programId: EURC.programAddress })
      .tokenRecurringLimit({
        mint: EURC.mint,
        recurringAmount: 100_000_000n,
        window: SPENDING_LIMIT.windowSlots,
      })
      .get();

    expect(actions).toEqual(expected.bytes());
    // The same as Swig stored on devnet.
    expect(actions).toEqual(onChainActions(0));
  });

  it("gives the guardian's role the replacements, and no program", async () => {
    const { instructions } = messageOf(
      await buildSwigWalletCreation(await creation()),
    );
    const data = instructions[3]?.data ?? new Uint8Array();

    expect(data.slice(16, 48)).toEqual(getAddressEncoder().encode(GUARDIAN));
    expect(addedActions(data)).toEqual(getGuardianActions().bytes());
    expect(addedActions(data)).toEqual(onChainActions(1));
    expect(getGuardianActions().hasProgramAction()).toBe(false);
    expect(getGuardianActions().count).toBe(2);
  });

  // `swig-wallet-creation.json`: a test account's, with a software passkey,
  // created through the API on devnet in December 2026.
  it("gives the bytes that landed on devnet, and accepts them", async () => {
    const bytes = (value: string) => getBase64Encoder().encode(value);
    const input: SwigWalletCreationInput = {
      id: bytes(landed.id),
      feePayer: address(landed.feePayer),
      passkey: bytes(landed.passkey),
      slot: BigInt(landed.signedSlot),
      assertion: {
        authenticatorData: bytes(landed.assertion.authenticatorData),
        clientDataJson: bytes(landed.assertion.clientDataJson),
        signature: bytes(landed.assertion.signature),
      },
      token: EURC,
      lifetime: {
        blockhash: blockhash(landed.blockhash),
        lastValidBlockHeight: 0n,
      },
    };

    const result = await checkSwigWalletCreation({
      ...input,
      currentSlot: BigInt(landed.slot),
    });

    if (!result.ok) throw new Error(result.problem);
    expect(result.transaction.messageBytes).toEqual(bytes(landed.message));
  });

  it("gives the same bytes for the same input", async () => {
    const input = await creation();
    const [first, second] = await Promise.all([
      buildSwigWalletCreation(input),
      buildSwigWalletCreation(input),
    ]);

    expect(second.messageBytes).toEqual(first.messageBytes);
  });
});

/** The only challenge asked for, with `changes` to what's signed. */
const challengeOf = async (changes: Partial<SwigGuardianSigningInput>) => {
  const challenges: Uint8Array[] = [];
  await signGuardian({
    ...signing,
    ...changes,
    sign: (challenge) => {
      challenges.push(challenge);
      return passkey.sign(challenge);
    },
  });
  expect(challenges).toHaveLength(1);
  expect(challenges[0]).toHaveLength(32);
  return challenges[0]?.toString();
};

describe("signGuardian", () => {
  it("asks once, for 32 bytes that change with what's signed", async () => {
    const challenges = await Promise.all([
      challengeOf({}),
      challengeOf({ config: createReference() }),
      challengeOf({ feePayer: createReference() }),
      challengeOf({ guardian: createReference() }),
      challengeOf({ slot: SIGNED_SLOT + 1n }),
    ]);

    expect(new Set(challenges).size).toBe(challenges.length);
    expect(await challengeOf({ guardian: GUARDIAN })).toBe(challenges[0]);
  });
});

describe("checkSwigWalletCreation", () => {
  it("accepts the passkey's answer and returns the transaction", async () => {
    const input = await creation();
    const result = await checkSwigWalletCreation({
      ...input,
      currentSlot: SIGNED_SLOT,
    });

    expect(result).toEqual({
      ok: true,
      transaction: await buildSwigWalletCreation(input),
    });
  });

  it.each<[string, () => Promise<Partial<SwigWalletCreationInput>>]>([
    [
      "another passkey's signature",
      async () => ({
        assertion: (await creation({ sign: createSoftwarePasskey().sign }))
          .assertion,
      }),
    ],
    [
      "a signature for another guardian",
      async () => ({
        assertion: (await creation({ guardian: createReference() })).assertion,
      }),
    ],
    [
      "a signature for another wallet",
      () => Promise.resolve({ id: new Uint8Array(32) }),
    ],
    [
      "a signature for another fee payer",
      () => Promise.resolve({ feePayer: createReference() }),
    ],
    [
      "a signature for another slot",
      () => Promise.resolve({ slot: SIGNED_SLOT - 1n }),
    ],
  ])("refuses %s", async (_, changes) => {
    expect(await check(await changes())).toEqual({
      ok: false,
      problem: "invalid-signature",
    });
  });

  it.each<[string, (assertion: PasskeyAssertion) => PasskeyAssertion]>([
    ["a short signature", (a) => ({ ...a, signature: a.signature.slice(1) })],
    [
      "a long signature",
      (a) => ({ ...a, signature: new Uint8Array([...a.signature, 0]) }),
    ],
    ["a signature of zeros", (a) => ({ ...a, signature: new Uint8Array(64) })],
    [
      "too much client data",
      (a) => ({ ...a, clientDataJson: new Uint8Array(1025) }),
    ],
    ["no client data", (a) => ({ ...a, clientDataJson: new Uint8Array() })],
    [
      "client data that isn't JSON",
      (a) => ({ ...a, clientDataJson: new Uint8Array([0xff, 0]) }),
    ],
    [
      "too much authenticator data",
      (a) => ({ ...a, authenticatorData: new Uint8Array(196) }),
    ],
    [
      "no authenticator data",
      (a) => ({ ...a, authenticatorData: new Uint8Array() }),
    ],
  ])("refuses %s", async (_, change) => {
    const { assertion } = await creation();

    expect(await check({ assertion: change(assertion) })).toEqual({
      ok: false,
      problem: "invalid-signature",
    });
  });

  it.each([
    ["an empty", new Uint8Array()],
    ["a 32-byte", new Uint8Array(32)],
    ["an uncompressed", new Uint8Array(65).fill(4)],
    ["an off-curve", new Uint8Array(33).fill(0xff)],
    ["a zero", new Uint8Array(33)],
  ])("refuses %s public key", async (_, publicKey) => {
    expect(await check({ passkey: publicKey })).toEqual({
      ok: false,
      problem: "invalid-passkey",
    });
  });

  it("refuses an answer without the user's verification", async () => {
    // Present, but not verified.
    const unverified = createSoftwarePasskey({}, { flags: 0x19 });
    const input = await creation({
      passkey: unverified.publicKey,
      sign: unverified.sign,
    });

    expect(await check({ ...input, passkey: unverified.publicKey })).toEqual({
      ok: false,
      problem: "user-not-verified",
    });
  });

  it.each([
    [0n, true],
    // 2,000 slots, less the 150 it may take to land.
    [1_850n, true],
    [1_851n, false],
    [1_000_000n, false],
  ])("after %i slots, accepts it: %s", async (age, ok) => {
    const result = await check({ currentSlot: SIGNED_SLOT + age });

    expect(result).toMatchObject(ok ? { ok } : { ok, problem: "expired" });
  });

  it("refuses a slot that hasn't come", async () => {
    expect(await check({ currentSlot: SIGNED_SLOT - 1n })).toEqual({
      ok: false,
      problem: "not-yet-valid",
    });
  });

  it.each([
    [-1n, "expired"],
    [2n ** 64n + SIGNED_SLOT, "not-yet-valid"],
  ])("doesn't throw with the slot %i", async (slot, problem) => {
    const input = await creation({ slot });

    expect(await check({ ...input, currentSlot: 100n })).toEqual({
      ok: false,
      problem,
    });
  });
});
