import { describe, expect, it } from "vitest";

import { salesSearchSchema } from "#/features/sales/utils/sales-search";

describe("salesSearchSchema", () => {
  it("reads a period and a status", () => {
    expect(
      salesSearchSchema.parse({ period: "week", status: "expired" }),
    ).toEqual({ period: "week", status: "expired" });
  });

  it.each([
    ["nothing", {}],
    ["the default period", { period: "today" }],
    ["garbage", { period: "year", status: 7 }],
  ])("falls back to the defaults for %s", (_, search) => {
    expect(salesSearchSchema.parse(search)).toEqual({});
  });
});
