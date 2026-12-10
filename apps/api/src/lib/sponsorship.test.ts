import {
  type AccountSignerMeta,
  type Address,
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  type Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Transaction,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { paymentFixture } from "@repo/payments/testing/payment-fixtures";
import { buildPaymentTransaction } from "@repo/payments/transfer";

import { findSponsoringProblem } from "#/lib/sponsorship";

const FEE_PAYER = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const AUTHORITY = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const OTHER = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
const COMPUTE_BUDGET_PROGRAM = address(
  "ComputeBudget111111111111111111111111111111",
);
const LIFETIME = {
  blockhash: blockhash("4NxcwpwRsrXLFX6knGRmw6dP8N8zGZPmqkhVyB3WvRQ3"),
  lastValidBlockHeight: 100n,
};
const EXPECTED = {
  feePayer: FEE_PAYER,
  authority: AUTHORITY,
  token: PAYMENT_TOKEN,
};

function signerMeta(signerAddress: Address): AccountSignerMeta {
  return {
    address: signerAddress,
    role: AccountRole.READONLY_SIGNER,
    signer: createNoopSigner(signerAddress),
  };
}

const authorityMeta = signerMeta(AUTHORITY);

const tokenTransfer: Instruction = {
  programAddress: PAYMENT_TOKEN.programAddress,
  accounts: [
    { address: OTHER, role: AccountRole.WRITABLE },
    { address: PAYMENT_TOKEN.mint, role: AccountRole.READONLY },
    { address: paymentFixture.recipient, role: AccountRole.WRITABLE },
    authorityMeta,
  ],
  data: new Uint8Array([12]),
};

/** A hand-made transaction, for the shapes `buildPaymentTransaction` never makes. */
function compile({
  version = 0,
  feePayer = FEE_PAYER,
  instructions = [tokenTransfer],
}: {
  version?: 0 | "legacy" | 1;
  feePayer?: Address;
  instructions?: Instruction[];
} = {}): Transaction {
  return compileTransaction(
    pipe(
      createTransactionMessage({ version }),
      (message) => setTransactionMessageFeePayer(feePayer, message),
      (message) =>
        setTransactionMessageLifetimeUsingBlockhash(LIFETIME, message),
      (message) => appendTransactionMessageInstructions(instructions, message),
    ),
  );
}

describe("findSponsoringProblem", () => {
  it("accepts the transaction buildPaymentTransaction makes", async () => {
    const transaction = await buildPaymentTransaction({
      request: {
        recipient: paymentFixture.recipient,
        amount: paymentFixture.amount,
        splToken: PAYMENT_TOKEN.mint,
        reference: [createReference()],
      },
      feePayer: FEE_PAYER,
      authority: AUTHORITY,
      token: PAYMENT_TOKEN,
      lifetime: LIFETIME,
    });

    expect(findSponsoringProblem(transaction, EXPECTED)).toBeNull();
  });

  it("accepts the hand-made equivalent, so the broken cases below isolate one rule", () => {
    expect(findSponsoringProblem(compile(), EXPECTED)).toBeNull();
  });

  it("rejects bytes that aren't a message", () => {
    const transaction: Transaction = {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the point is bytes Kit never branded
      messageBytes: Uint8Array.of(
        1,
        2,
        3,
      ) as unknown as Transaction["messageBytes"],
      signatures: {},
    };

    expect(findSponsoringProblem(transaction, EXPECTED)).toBe("undecodable");
  });

  it("rejects legacy messages", () => {
    expect(
      findSponsoringProblem(compile({ version: "legacy" }), EXPECTED),
    ).toBe("unsupported_version");
  });

  // Kit 8.6 compiles v1 messages, so this decodes and fails on the version.
  it("rejects v1 messages", () => {
    expect(findSponsoringProblem(compile({ version: 1 }), EXPECTED)).toBe(
      "unsupported_version",
    );
  });

  it("rejects a fee payer other than the expected one", () => {
    expect(
      findSponsoringProblem(compile({ feePayer: AUTHORITY }), EXPECTED),
    ).toBe("wrong_fee_payer");
  });

  it("rejects a third signer", () => {
    const withThirdSigner: Instruction = {
      ...tokenTransfer,
      accounts: [...(tokenTransfer.accounts ?? []), signerMeta(OTHER)],
    };

    expect(
      findSponsoringProblem(
        compile({ instructions: [withThirdSigner] }),
        EXPECTED,
      ),
    ).toBe("unexpected_signers");
  });

  it("rejects signatures for other keys than the two signers", () => {
    const transaction = compile();

    expect(
      findSponsoringProblem(
        { ...transaction, signatures: { [FEE_PAYER]: null, [OTHER]: null } },
        EXPECTED,
      ),
    ).toBe("unexpected_signers");
  });

  it("rejects the fee payer as an account of the token instruction", () => {
    const spendsFeePayer: Instruction = {
      ...tokenTransfer,
      accounts: [...(tokenTransfer.accounts ?? []), signerMeta(FEE_PAYER)],
    };

    expect(
      findSponsoringProblem(
        compile({ instructions: [spendsFeePayer] }),
        EXPECTED,
      ),
    ).toBe("fee_payer_in_instruction");
  });

  it("rejects a System transfer from the fee payer", () => {
    const drain: Instruction = {
      programAddress: SYSTEM_PROGRAM,
      accounts: [
        signerMeta(FEE_PAYER),
        authorityMeta,
        { address: OTHER, role: AccountRole.WRITABLE },
      ],
      data: new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
    };

    expect(
      findSponsoringProblem(
        compile({ instructions: [drain, tokenTransfer] }),
        EXPECTED,
      ),
    ).toBe("fee_payer_in_instruction");
  });

  it("rejects more than one instruction", () => {
    expect(
      findSponsoringProblem(
        compile({ instructions: [tokenTransfer, tokenTransfer] }),
        EXPECTED,
      ),
    ).toBe("unexpected_instructions");
  });

  it("rejects an instruction of another program", () => {
    const computeBudget: Instruction = {
      programAddress: COMPUTE_BUDGET_PROGRAM,
      accounts: [authorityMeta],
      data: new Uint8Array([2, 64, 13, 3, 0]),
    };

    expect(
      findSponsoringProblem(
        compile({ instructions: [computeBudget] }),
        EXPECTED,
      ),
    ).toBe("unexpected_program");
  });
});
