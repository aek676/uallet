import {
  defaultParseSearch,
  defaultStringifySearch,
} from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { createReference } from "@repo/payments/reference";

import { paySearchSchema } from "#/features/pay/utils/pay-search";
import { toPaymentLink } from "#/features/pay/utils/payment-link";

const link = toPaymentLink({ reference: createReference() });

/** What `/pay` reads back from a URL the router built. */
function throughUrl(search: Record<string, unknown>) {
  return paySearchSchema.parse(
    defaultParseSearch(defaultStringifySearch(search)),
  );
}

describe("paySearchSchema", () => {
  it("gets back a link from the URL as is", () => {
    expect(throughUrl({ link })).toEqual({ link });
  });

  it("keeps a link a single search param", () => {
    const params = new URLSearchParams(defaultStringifySearch({ link }));
    expect([...params.keys()]).toEqual(["link"]);
    expect(params.get("link")).toBe(link);
  });

  it.each([
    ["missing", {}],
    ["a number", { link: 42 }],
    ["an object", { link: { a: 1 } }],
  ])("turns a %s link into an empty one", (_, search) => {
    expect(throughUrl(search)).toEqual({ link: "" });
  });
});
