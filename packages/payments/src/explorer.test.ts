import { address, signature } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { SOLANA_NETWORK } from "./config";
import { getExplorerAddressUrl, getExplorerTransactionUrl } from "./explorer";

const cluster = `?cluster=${SOLANA_NETWORK.cluster}`;

describe("Solana Explorer links", () => {
  it("links to a transaction", () => {
    const sent = signature("1".repeat(64));

    expect(getExplorerTransactionUrl(sent)).toBe(
      `https://explorer.solana.com/tx/${sent}${cluster}`,
    );
  });

  it("links to an address", () => {
    const account = address("11111111111111111111111111111111");

    expect(getExplorerAddressUrl(account)).toBe(
      `https://explorer.solana.com/address/${account}${cluster}`,
    );
  });
});
