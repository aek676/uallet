import { getTransferCheckedInstructionDataDecoder } from "@solana-program/token";
import {
  AccountRole,
  address,
  blockhash,
  createNoopSigner,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  EURC,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
  type Token,
} from "./config";
import { createReference } from "./reference";
import type { TransferRequest } from "./solana-pay";
import { getAssociatedTokenAddress } from "./token-account";
import {
  buildPaymentInstructions,
  buildPaymentTransaction,
  PAYMENT_TRANSFER_INDEX,
} from "./transfer";

const authority = createNoopSigner(
  address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7"),
);
const feePayer = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const recipient = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");

function requestFor(token: Pick<Token, "mint">): TransferRequest {
  return {
    recipient,
    amount: 1_200_000n,
    splToken: token.mint,
    reference: [createReference()],
    label: "Cafetería Central",
  };
}

describe("buildPaymentInstructions", () => {
  it("is a single transfer, without creating the recipient's token account", async () => {
    const instructions = await buildPaymentInstructions({
      request: requestFor(EURC),
      authority,
      token: EURC,
    });

    expect(instructions.map((ix) => ix.programAddress)).toEqual([
      TOKEN_PROGRAM_ADDRESS,
    ]);
  });

  it("transfers the exact amount between the token accounts", async () => {
    const instructions = await buildPaymentInstructions({
      request: requestFor(EURC),
      authority,
      token: EURC,
    });

    const transfer = instructions[0];

    expect(transfer.accounts?.slice(0, 4).map((a) => a.address)).toEqual([
      await getAssociatedTokenAddress(authority.address, EURC),
      EURC.mint,
      await getAssociatedTokenAddress(recipient, EURC),
      authority.address,
    ]);
    expect(transfer.accounts?.[3]?.role).toBe(AccountRole.READONLY_SIGNER);

    const data = getTransferCheckedInstructionDataDecoder().decode(
      transfer.data!,
    );
    expect(data.amount).toBe(1_200_000n);
    expect(data.decimals).toBe(EURC.decimals);
  });

  it("appends the references as read-only accounts, in order", async () => {
    const reference = [createReference(), createReference()];
    const instructions = await buildPaymentInstructions({
      request: { ...requestFor(EURC), reference },
      authority,
      token: EURC,
    });

    expect(instructions[0].accounts?.slice(4)).toEqual(
      reference.map((account) => ({
        address: account,
        role: AccountRole.READONLY,
      })),
    );
  });

  it("uses the token's program, so Token-2022 works too", async () => {
    const campusToken: Token = {
      mint: createReference(),
      decimals: 2,
      symbol: "UAL",
      programAddress: TOKEN_2022_PROGRAM_ADDRESS,
    };
    const instructions = await buildPaymentInstructions({
      request: { ...requestFor(campusToken), amount: 120n },
      authority,
      token: campusToken,
    });
    const [transfer] = instructions;

    expect(transfer?.programAddress).toBe(TOKEN_2022_PROGRAM_ADDRESS);
    expect(transfer?.accounts?.[2]?.address).toBe(
      await getAssociatedTokenAddress(recipient, campusToken),
    );

    const data = getTransferCheckedInstructionDataDecoder().decode(
      transfer.data!,
    );
    expect(data.amount).toBe(120n);
    expect(data.decimals).toBe(2);
  });

  it("rejects a request for another token", async () => {
    await expect(
      buildPaymentInstructions({
        request: { ...requestFor(EURC), splToken: createReference() },
        authority,
        token: EURC,
      }),
    ).rejects.toThrow("Can't pay with this token");
  });
});

describe("buildPaymentTransaction", () => {
  const lifetime = {
    blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
    lastValidBlockHeight: 1_000n,
  };

  async function build(request = requestFor(EURC)) {
    return buildPaymentTransaction({
      request,
      feePayer,
      authority: authority.address,
      token: EURC,
      lifetime,
    });
  }

  it("is a v0 transaction paid by the fee authority, unsigned, with a single transfer", async () => {
    const request = requestFor(EURC);
    const transaction = await build(request);
    const message = getCompiledTransactionMessageDecoder().decode(
      transaction.messageBytes,
    );

    if (message.version !== 0) throw new Error("Not a v0 transaction");
    expect(message.staticAccounts[0]).toBe(feePayer);
    expect(message.header.numSignerAccounts).toBe(2);
    expect(message.staticAccounts[1]).toBe(authority.address);
    expect(message.lifetimeToken).toBe(lifetime.blockhash);
    expect(message.instructions).toHaveLength(1);
    expect(
      message.staticAccounts[
        message.instructions[PAYMENT_TRANSFER_INDEX]?.programAddressIndex ?? -1
      ],
    ).toBe(TOKEN_PROGRAM_ADDRESS);
    expect(transaction.signatures).toEqual({
      [feePayer]: null,
      [authority.address]: null,
    });
    expect(transaction.lifetimeConstraint).toEqual(lifetime);
  });

  it("keeps the fee authority out of every instruction", async () => {
    const transaction = await build();
    const message = getCompiledTransactionMessageDecoder().decode(
      transaction.messageBytes,
    );

    if (message.version !== 0) throw new Error("Not a v0 transaction");
    for (const instruction of message.instructions) {
      const accounts = (instruction.accountIndices ?? []).map(
        (index) => message.staticAccounts[index],
      );
      expect(accounts).not.toContain(feePayer);
    }
  });

  it("always gives the same bytes for the same input", async () => {
    const request = requestFor(EURC);
    const [first, second] = await Promise.all([build(request), build(request)]);

    expect(second.messageBytes).toEqual(first.messageBytes);
  });

  it("survives encoding, as the API sends it", async () => {
    const transaction = await build();
    const decoded = getTransactionDecoder().decode(
      getTransactionEncoder().encode(transaction),
    );

    expect(decoded.messageBytes).toEqual(transaction.messageBytes);
  });

  it("changes with the charge", async () => {
    const request = requestFor(EURC);
    const [paid, other] = await Promise.all([
      build(request),
      build({ ...request, amount: request.amount + 1n }),
    ]);

    expect(other.messageBytes).not.toEqual(paid.messageBytes);
  });
});
