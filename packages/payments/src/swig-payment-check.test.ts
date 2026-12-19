import {
  address,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  getTransactionEncoder,
  type Instruction,
  pipe,
  type ReadonlyUint8Array,
  setTransactionMessageConfig,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  passkeyPaymentFixtures,
  paymentSwigFixture,
} from "@repo/payments/testing/payment-fixtures";
import { createSoftwarePasskey } from "@repo/payments/testing/software-passkey";

import { EURC, TOKEN_2022_PROGRAM_ADDRESS } from "./config";
import { createReference } from "./reference";
import {
  buildSwigPaymentInstructions,
  buildSwigPaymentTransaction,
  SWIG_PAYMENT_LIMITS,
  type SwigPaymentTransactionInput,
} from "./swig-payment";
import {
  checkSwigPayment,
  type SwigPaymentExpectation,
} from "./swig-payment-check";
import { buildPaymentTransaction } from "./transfer";

const feePayer = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const passkey = createSoftwarePasskey();
const lifetime = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 1_000n,
};
const SIGNED_SLOT = 1_000n;

const payment: SwigPaymentTransactionInput = {
  request: {
    recipient: address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99"),
    amount: 1_200_000n,
    splToken: EURC.mint,
    reference: [createReference()],
    label: "Cafetería Central",
  },
  wallet: {
    config: address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7"),
    passkey: passkey.publicKey,
    counter: 4,
  },
  slot: SIGNED_SLOT,
  token: EURC,
  sign: passkey.sign,
  feePayer,
  lifetime,
};

const expected: SwigPaymentExpectation = {
  request: payment.request,
  wallet: payment.wallet,
  feePayer,
  token: EURC,
  currentSlot: SIGNED_SLOT + 10n,
};

async function wire(changes: Partial<SwigPaymentTransactionInput> = {}) {
  const transaction = await buildSwigPaymentTransaction({
    ...payment,
    ...changes,
  });
  return getTransactionEncoder().encode(transaction);
}

function wireOf(
  instructions: Instruction[],
  { limits = SWIG_PAYMENT_LIMITS, payer = feePayer } = {},
): ReadonlyUint8Array {
  return getTransactionEncoder().encode(
    compileTransaction(
      pipe(
        createTransactionMessage({ version: 1 }),
        (message) => setTransactionMessageFeePayer(payer, message),
        (message) =>
          setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
        (message) => setTransactionMessageConfig(limits, message),
        (message) =>
          appendTransactionMessageInstructions(instructions, message),
      ),
    ),
  );
}

const extraInstruction: Instruction = {
  programAddress: address("11111111111111111111111111111111"),
  data: new Uint8Array([2, 0, 0, 0]),
};

describe("checkSwigPayment", () => {
  it("accepts the payment of the charge and returns the one it built", async () => {
    const transaction = await buildSwigPaymentTransaction(payment);
    const result = await checkSwigPayment(
      getTransactionEncoder().encode(transaction),
      expected,
    );

    if (!result.ok) throw new Error(result.problem);
    expect(result.transaction.messageBytes).toEqual(transaction.messageBytes);
    expect(result.transaction.signatures).toEqual({ [feePayer]: null });
    expect(result.payment.slot).toBe(SIGNED_SLOT);
  });

  it("gives what's needed to send it again with another blockhash", async () => {
    const result = await checkSwigPayment(await wire(), expected);
    if (!result.ok) throw new Error(result.problem);
    const { slot, assertion } = result.payment;

    const again = await wire({
      slot,
      sign: () => Promise.resolve(assertion),
      lifetime: {
        blockhash: blockhash("4NxcwpwRsrXLFX6knGRmw6dP8N8zGZPmqkhVyB3WvRQ3"),
        lastValidBlockHeight: 2_000n,
      },
    });

    expect(await checkSwigPayment(again, expected)).toMatchObject({ ok: true });
  });

  it("accepts a browser that adds fields to the client data", async () => {
    const other = createSoftwarePasskey({ other_keys_can_be_added_here: "…" });
    const wallet = { ...payment.wallet, passkey: other.publicKey };

    expect(
      await checkSwigPayment(await wire({ wallet, sign: other.sign }), {
        ...expected,
        wallet,
      }),
    ).toMatchObject({ ok: true });
  });

  it("accepts Bitwarden's signature in a payment that landed on devnet", async () => {
    const fixture = paymentSwigFixture;
    const real = {
      request: {
        recipient: fixture.recipient,
        amount: fixture.amount,
        splToken: fixture.token.mint,
        reference: fixture.reference,
      },
      wallet: fixture.wallet,
      token: fixture.token,
      feePayer: fixture.feePayer,
    };
    const bytes = await wire({
      ...real,
      slot: fixture.signedSlot,
      lifetime: { blockhash: fixture.blockhash, lastValidBlockHeight: 0n },
      sign: () => Promise.resolve(fixture.assertion),
    });

    expect(
      await checkSwigPayment(bytes, {
        ...real,
        currentSlot: fixture.landedSlot,
      }),
    ).toMatchObject({ ok: true });
  });

  it.each(passkeyPaymentFixtures)(
    "builds and accepts the payment signed by $passkey",
    async ({ assertion, signedSlot, message, ...fixture }) => {
      const transaction = await buildSwigPaymentTransaction({
        ...fixture,
        slot: signedSlot,
        lifetime: { blockhash: fixture.blockhash, lastValidBlockHeight: 0n },
        sign: () => Promise.resolve(assertion),
      });

      expect(transaction.messageBytes).toEqual(message);
      expect(
        await checkSwigPayment(getTransactionEncoder().encode(transaction), {
          ...fixture,
          currentSlot: signedSlot,
        }),
      ).toMatchObject({ ok: true });
    },
  );

  it.each<[string, Partial<SwigPaymentTransactionInput>]>([
    ["amount", { request: { ...payment.request, amount: 1_200_001n } }],
    [
      "recipient",
      { request: { ...payment.request, recipient: createReference() } },
    ],
    [
      "reference",
      { request: { ...payment.request, reference: [createReference()] } },
    ],
    ["wallet", { wallet: { ...payment.wallet, config: createReference() } }],
    [
      "passkey",
      {
        wallet: {
          ...payment.wallet,
          passkey: createSoftwarePasskey().publicKey,
        },
      },
    ],
    ["fee payer", { feePayer: createReference() }],
    [
      "token program",
      { token: { ...EURC, programAddress: TOKEN_2022_PROGRAM_ADDRESS } },
    ],
  ])("refuses another %s", async (_, changes) => {
    expect(await checkSwigPayment(await wire(changes), expected)).toEqual({
      ok: false,
      problem: "not-this-payment",
    });
  });

  it("refuses another mint", async () => {
    const token = { ...EURC, mint: createReference() };
    const bytes = await wire({
      token,
      request: { ...payment.request, splToken: token.mint },
    });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "not-this-payment",
    });
  });

  it("refuses another role", async () => {
    const [secp256r1, swig] = await buildSwigPaymentInstructions(payment);
    const data = new Uint8Array(swig.data ?? []);
    data[4] = 1;

    expect(
      await checkSwigPayment(wireOf([secp256r1, { ...swig, data }]), expected),
    ).toEqual({ ok: false, problem: "not-this-payment" });
  });

  it.each([
    ["before", (pair: Instruction[]) => [extraInstruction, ...pair]],
    ["between", ([a, b]: Instruction[]) => [a, extraInstruction, b]],
    ["after", (pair: Instruction[]) => [...pair, extraInstruction]],
  ])("refuses an extra instruction %s", async (_, add) => {
    const instructions = await buildSwigPaymentInstructions(payment);

    expect(
      await checkSwigPayment(wireOf(add(instructions)), expected),
    ).toMatchObject({ ok: false });
  });

  it("refuses other limits, which the fee payer would pay", async () => {
    const instructions = await buildSwigPaymentInstructions(payment);
    const bytes = wireOf(instructions, {
      limits: { ...SWIG_PAYMENT_LIMITS, computeUnitLimit: 1_400_000 },
    });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "not-this-payment",
    });
  });

  it("refuses the fee payer in an instruction, even if the charge has it", async () => {
    const request = { ...payment.request, reference: [feePayer] };

    expect(
      await checkSwigPayment(await wire({ request }), { ...expected, request }),
    ).toEqual({ ok: false, problem: "fee-payer-in-instruction" });
  });

  it.each([
    ["accepts the last valid slot", 2_000n, null],
    ["refuses it one slot later", 2_001n, "expired"],
    ["refuses a slot that hasn't come", -1n, "expired"],
  ])("%s", async (_, age, problem) => {
    const result = await checkSwigPayment(await wire(), {
      ...expected,
      currentSlot: SIGNED_SLOT + age,
    });

    expect(result.ok ? null : result.problem).toBe(problem);
  });

  it.each([
    ["already used", 5],
    ["for a later payment", 3],
  ])("refuses a signature %s", async (_, counter) => {
    expect(
      await checkSwigPayment(await wire(), {
        ...expected,
        wallet: { ...payment.wallet, counter },
      }),
    ).toEqual({ ok: false, problem: "wrong-counter" });
  });

  it("refuses the passkey's signature of another payment", async () => {
    const { sign } = payment;
    const bytes = await wire({ sign: () => sign(new Uint8Array(32)) });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "invalid-signature",
    });
  });

  it("refuses another passkey's signature", async () => {
    const bytes = await wire({ sign: createSoftwarePasskey().sign });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "invalid-signature",
    });
  });

  it("refuses the creation of a passkey, which isn't an approval", async () => {
    const creating = createSoftwarePasskey({ type: "webauthn.create" });
    const wallet = { ...payment.wallet, passkey: creating.publicKey };

    expect(
      await checkSwigPayment(await wire({ wallet, sign: creating.sign }), {
        ...expected,
        wallet,
      }),
    ).toEqual({ ok: false, problem: "invalid-signature" });
  });

  it("refuses a blank signature and client data that isn't JSON", async () => {
    const blank = await wire({
      sign: async (challenge) => ({
        ...(await passkey.sign(challenge)),
        signature: new Uint8Array(64),
      }),
    });
    const notJson = await wire({
      sign: async (challenge) => ({
        ...(await passkey.sign(challenge)),
        clientDataJson: new Uint8Array([0xff]),
      }),
    });

    for (const bytes of [blank, notJson]) {
      expect(await checkSwigPayment(bytes, expected)).toEqual({
        ok: false,
        problem: "invalid-signature",
      });
    }
  });

  it("can't read anything that isn't a v1 pair with a passkey's answer", async () => {
    const web3AuthPayment = await buildPaymentTransaction({
      request: payment.request,
      feePayer,
      authority: payment.wallet.config,
      token: EURC,
      lifetime,
    });
    const [secp256r1, swig] = await buildSwigPaymentInstructions(payment);
    const cut = { ...swig, data: swig.data?.slice(0, 40) };

    for (const bytes of [
      new Uint8Array(),
      new Uint8Array(100).fill(0xff),
      getTransactionEncoder().encode(web3AuthPayment),
      wireOf([secp256r1]),
      wireOf([extraInstruction, extraInstruction]),
      wireOf([secp256r1, cut]),
    ]) {
      expect(await checkSwigPayment(bytes, expected)).toEqual({
        ok: false,
        problem: "unreadable",
      });
    }
  });
});
