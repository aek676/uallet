import { getTransferCheckedInstructionDataDecoder } from "@solana-program/token";
import {
  AccountRole,
  address,
  blockhash,
  getCompiledTransactionMessageDecoder,
} from "@solana/kit";
import { findSwigPdaRaw, findSwigSystemAddressPdaRaw } from "@swig-wallet/lib";
import { describe, expect, it } from "vitest";

import { createSoftwarePasskey } from "@repo/payments/testing/software-passkey";

import { EURC, TOKEN_2022_PROGRAM_ADDRESS, type Token } from "./config";
import { createReference } from "./reference";
import type { TransferRequest } from "./solana-pay";
import {
  buildSwigPaymentInstructions,
  buildSwigPaymentTransaction,
  getSwigConfigAddress,
  getSwigWalletAddress,
  SECP256R1_PROGRAM_ADDRESS,
  SWIG_PAYMENT_LIMITS,
  SWIG_PROGRAM_ADDRESS,
} from "./swig-payment";
import { getAssociatedTokenAddress } from "./token-account";

const config = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const feePayer = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const recipient = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const passkey = createSoftwarePasskey();
const campusToken: Token = {
  mint: createReference(),
  decimals: 2,
  symbol: "UAL",
  programAddress: TOKEN_2022_PROGRAM_ADDRESS,
};

function inputFor(token: Token, request: Partial<TransferRequest> = {}) {
  return {
    request: {
      recipient,
      amount: 120n,
      splToken: token.mint,
      reference: [createReference()],
      ...request,
    },
    wallet: { config, passkey: passkey.publicKey, counter: 4 },
    slot: 1_000n,
    token,
    sign: passkey.sign,
  };
}

describe("getSwigConfigAddress", () => {
  const id = Uint8Array.from({ length: 32 }, (_, i) => i);

  it("is the one Swig's SDK derives", async () => {
    const [expected] = await findSwigPdaRaw(id);

    expect(await getSwigConfigAddress(id)).toBe(expected.toBase58());
  });

  it.each([31, 33])("refuses an id of %i bytes", async (length) => {
    await expect(getSwigConfigAddress(new Uint8Array(length))).rejects.toThrow(
      RangeError,
    );
  });
});

describe("getSwigWalletAddress", () => {
  it("is the one Swig's SDK derives", async () => {
    const [expected] = await findSwigSystemAddressPdaRaw(config);

    expect(await getSwigWalletAddress(config)).toBe(expected.toBase58());
  });
});

describe("buildSwigPaymentInstructions", () => {
  it("is the passkey's signature, then Swig", async () => {
    const instructions = await buildSwigPaymentInstructions(inputFor(EURC));

    expect(instructions.map((ix) => ix.programAddress)).toEqual([
      SECP256R1_PROGRAM_ADDRESS,
      SWIG_PROGRAM_ADDRESS,
    ]);
  });

  it.each([
    ["the classic Token program", EURC],
    ["Token-2022", campusToken],
  ])("carries the exact transfer with %s", async (_, token) => {
    const input = inputFor(token);
    const [, swig] = await buildSwigPaymentInstructions(input);
    const wallet = await getSwigWalletAddress(config);

    expect(swig?.accounts?.slice(4)).toEqual([
      { address: token.programAddress, role: AccountRole.READONLY },
      {
        address: await getAssociatedTokenAddress(wallet, token),
        role: AccountRole.WRITABLE,
      },
      { address: token.mint, role: AccountRole.READONLY },
      {
        address: await getAssociatedTokenAddress(recipient, token),
        role: AccountRole.WRITABLE,
      },
      { address: input.request.reference[0], role: AccountRole.READONLY },
    ]);
    // One instruction: the program's index, its accounts' and its data.
    const data = swig?.data ?? new Uint8Array();
    expect(data.slice(8, 18)).toEqual(
      new Uint8Array([1, 4, 5, 5, 6, 7, 1, 8, 10, 0]),
    );
    expect(
      getTransferCheckedInstructionDataDecoder().decode(data.slice(18, 28)),
    ).toMatchObject({ amount: 120n, decimals: token.decimals });
  });

  it("asks the passkey once, for 32 bytes that change with the payment", async () => {
    const reference = [createReference()];
    const challengeOf = async (
      request: Partial<TransferRequest>,
      changes: { slot?: bigint; counter?: number } = {},
    ) => {
      const challenges: Uint8Array[] = [];
      const input = inputFor(EURC, { reference, ...request });
      await buildSwigPaymentInstructions({
        ...input,
        slot: changes.slot ?? input.slot,
        wallet: {
          ...input.wallet,
          counter: changes.counter ?? input.wallet.counter,
        },
        sign: (challenge) => {
          challenges.push(challenge);
          return passkey.sign(challenge);
        },
      });
      expect(challenges).toHaveLength(1);
      expect(challenges[0]).toHaveLength(32);
      return challenges[0]?.toString();
    };

    const challenges = await Promise.all([
      challengeOf({}),
      challengeOf({ amount: 121n }),
      challengeOf({ recipient: createReference() }),
      challengeOf({ reference: [createReference()] }),
      challengeOf({}, { slot: 1_001n }),
      challengeOf({}, { counter: 5 }),
    ]);

    expect(new Set(challenges).size).toBe(challenges.length);
    expect(await challengeOf({})).toBe(challenges[0]);
  });

  it("rejects a request for another token", async () => {
    await expect(
      buildSwigPaymentInstructions(
        inputFor(EURC, { splToken: createReference() }),
      ),
    ).rejects.toThrow("Can't pay with this token");
  });
});

describe("buildSwigPaymentTransaction", () => {
  const lifetime = {
    blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
    lastValidBlockHeight: 1_000n,
  };

  it("is v1 with its limits, and only the fee payer signs it", async () => {
    const transaction = await buildSwigPaymentTransaction({
      ...inputFor(EURC),
      feePayer,
      lifetime,
    });
    const message = getCompiledTransactionMessageDecoder().decode(
      transaction.messageBytes,
    );

    if (message.version !== 1) throw new Error("Not a v1 transaction");
    expect(message.numInstructions).toBe(2);
    expect(message.header.numSignerAccounts).toBe(1);
    expect(message.configValues.map(({ value }) => value)).toEqual([
      SWIG_PAYMENT_LIMITS.computeUnitLimit,
      SWIG_PAYMENT_LIMITS.loadedAccountsDataSizeLimit,
    ]);
    expect(transaction.signatures).toEqual({ [feePayer]: null });
  });

  it("gives the same bytes again with the passkey's answer", async () => {
    const input = { ...inputFor(EURC), feePayer, lifetime };
    const assertions: Awaited<ReturnType<typeof passkey.sign>>[] = [];
    const first = await buildSwigPaymentTransaction({
      ...input,
      sign: async (challenge) => {
        const assertion = await passkey.sign(challenge);
        assertions.push(assertion);
        return assertion;
      },
    });
    const second = await buildSwigPaymentTransaction({
      ...input,
      sign: () => Promise.resolve(assertions[0]),
    });

    expect(second.messageBytes).toEqual(first.messageBytes);
  });
});
