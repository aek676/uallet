import { describe, expect, it } from "vitest";

import {
  findChargeAmountProblem,
  findConceptProblem,
  MAX_CHARGE_UNITS,
  MAX_CONCEPT_LENGTH,
  normalizeConcept,
} from "./charge";

describe("findChargeAmountProblem", () => {
  it.each([
    ["a cent", 10_000n],
    ["€1.20", 1_200_000n],
    ["exactly the maximum", MAX_CHARGE_UNITS],
  ])("accepts %s", (_, units) => {
    expect(findChargeAmountProblem(units)).toBeNull();
  });

  it.each([
    ["zero", 0n, "not-positive"],
    ["a negative amount", -10_000n, "not-positive"],
    ["a fraction of a cent", 1_234_000n + 1n, "too-many-decimals"],
    ["3 decimals", 1_234_000n, "too-many-decimals"],
    ["a cent over the maximum", MAX_CHARGE_UNITS + 10_000n, "too-large"],
  ])("rejects %s", (_, units, problem) => {
    expect(findChargeAmountProblem(units)).toBe(problem);
  });

  it("is €100 at most", () => {
    expect(MAX_CHARGE_UNITS).toBe(100_000_000n);
  });
});

describe("normalizeConcept", () => {
  it.each([
    [undefined, undefined],
    ["", undefined],
    ["   ", undefined],
    ["  Bocadillo  ", "Bocadillo"],
  ])("normalizes %j as %j", (input, output) => {
    expect(normalizeConcept(input)).toBe(output);
  });
});

describe("findConceptProblem", () => {
  it("accepts the maximum length", () => {
    expect(findConceptProblem("a".repeat(MAX_CONCEPT_LENGTH))).toBeNull();
  });

  it("rejects longer concepts", () => {
    expect(findConceptProblem("a".repeat(MAX_CONCEPT_LENGTH + 1))).toBe(
      "too-long",
    );
  });
});
