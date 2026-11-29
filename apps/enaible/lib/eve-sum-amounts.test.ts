import { describe, expect, it } from "vitest";
import { sumAmounts, sumAmountsInput } from "../agent/tools/sum_amounts";

describe("Eve example sum tool", () => {
  it("adds validated whole pence without floating point money arithmetic", () => {
    const input = sumAmountsInput.parse({ amountsPence: [1250, 340, 5] });
    expect(sumAmounts(input)).toEqual({ totalPence: 1595 });
  });
  it.each([
    { amountsPence: [] },
    { amountsPence: [0.5] },
    { amountsPence: [-1] },
    { amountsPence: [100_000_001] },
    { amountsPence: Array(101).fill(1) },
    { amountsPence: [1], tenantId: "another-tenant" },
  ])("rejects invalid or unexpected input", (input) => {
    expect(sumAmountsInput.safeParse(input).success).toBe(false);
  });
});
