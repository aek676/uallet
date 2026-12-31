import {
  address,
  getBase64Encoder,
  lamports,
  type MaybeEncodedAccount,
} from "@solana/kit";
import { Swig } from "@swig-wallet/lib";
import { describe, expect, it } from "vitest";

import { EURC, GUARDIAN, TOKEN_2022_PROGRAM_ADDRESS } from "./config";
// Accounts Swig's program wrote, from simulations on devnet (nothing was sent,
// December 2026) of `buildSwigWalletCreation` with a random id and a software
// passkey (`guarded`), and of variants of it built by hand: the passkey with
// only `manageAuthority`, without a second role (`unguarded`) or with another
// one, and `noPasskey` with an Ed25519 first role.
import fixtures from "./fixtures/swig-wallets.json";
import { readSwigWallet } from "./swig-wallet";

type Fixture = (typeof fixtures)["guarded"];

function accountOf({ address: config, owner, data }: Fixture) {
  const bytes = getBase64Encoder().encode(data);
  return {
    exists: true,
    address: address(config),
    programAddress: address(owner),
    data: new Uint8Array(bytes),
    executable: false,
    lamports: lamports(1n),
    space: BigInt(bytes.length),
  } satisfies MaybeEncodedAccount;
}

function rolesOf({ address: config, data }: Fixture) {
  return Swig.fromRawAccountData(
    address(config),
    new Uint8Array(getBase64Encoder().encode(data)),
  ).roles;
}

describe("readSwigWallet", () => {
  it("reads a wallet with its guardian", () => {
    expect(readSwigWallet(accountOf(fixtures.guarded))).toEqual({
      config: fixtures.guarded.address,
      passkey: new Uint8Array(
        getBase64Encoder().encode(fixtures.guarded.passkey),
      ),
      // The signature that added the guardian.
      counter: 1,
      guarded: true,
    });
  });

  it.each([
    ["no guardian", fixtures.unguarded, 0],
    ["a guardian that can also use any program", fixtures.extraPermission, 1],
    ["a guardian that can't replace itself", fixtures.missingPermission, 1],
    ["another guardian", fixtures.otherGuardian, 1],
  ])("isn't guarded with %s", (_, fixture, counter) => {
    expect(readSwigWallet(accountOf(fixture))).toMatchObject({
      guarded: false,
      counter,
    });
  });

  it("takes the guardian it's given", () => {
    const account = accountOf(fixtures.otherGuardian);
    const guardian = address(fixtures.otherGuardian.guardian);

    expect(readSwigWallet(account, { guardian })?.guarded).toBe(true);
    expect(
      readSwigWallet(accountOf(fixtures.guarded), { guardian })?.guarded,
    ).toBe(false);
  });

  it("is null without an account", () => {
    expect(
      readSwigWallet({ exists: false, address: address(GUARDIAN) }),
    ).toBeNull();
  });

  it("is null for another program's account", () => {
    expect(
      readSwigWallet({
        ...accountOf(fixtures.guarded),
        programAddress: TOKEN_2022_PROGRAM_ADDRESS,
      }),
    ).toBeNull();
  });

  it("throws if the first role isn't a passkey", () => {
    expect(() => readSwigWallet(accountOf(fixtures.noPasskey))).toThrow(
      "No passkey",
    );
  });
});

describe("the roles of a new wallet", () => {
  const [passkey, guardian] = rolesOf(fixtures.guarded);

  it("lets the passkey manage the roles and pay with the token", () => {
    // `manageAuthority`, `programLimit` and `tokenRecurringLimit`.
    expect(passkey?.actions.count).toBe(3);
    expect(passkey?.actions.canManageAuthority()).toBe(true);
    expect(passkey?.actions.tokenSpendLimit(EURC.mint)).toBe(100_000_000n);
    expect(passkey?.actions.isRoot()).toBe(false);
    expect(passkey?.actions.canUseProgram(EURC.programAddress)).toBe(true);
    expect(passkey?.actions.canUseProgram(TOKEN_2022_PROGRAM_ADDRESS)).toBe(
      false,
    );
  });

  it("gives the guardian nothing but the two replacements", () => {
    expect(guardian?.actions.count).toBe(2);
    expect(guardian?.actions.hasProgramAction()).toBe(false);
    expect(guardian?.actions.canUseProgram(EURC.programAddress)).toBe(false);
    expect(guardian?.actions.canManageAuthority()).toBe(false);
  });
});
