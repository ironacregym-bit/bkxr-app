import { describe, expect, it } from "vitest";
import { invoiceInputSchema, parseAmount } from "./invoice-schemas";
import { invoiceCsv } from "./invoice-export";

describe("invoice validation and export", () => {
  it("uses integer minor units and rejects invalid amounts and dates", () => {
    expect(parseAmount("125.9")).toBe(12590);
    for (const amount of ["-1", "1.234", "£5", "1e2", "1000001"]) expect(() => parseAmount(amount)).toThrow();
    const invoice = { driver: "Pat", reference: "001", date: "2025-02-29", currency: "GBP", amountMinor: 123, details: "" };
    expect(invoiceInputSchema.safeParse(invoice).success).toBe(false);
    expect(invoiceInputSchema.safeParse({ ...invoice, date: "2024-02-29", tenantId: "other" }).success).toBe(false);
  });
  it("exports only approved records, quoting CSV and neutralising spreadsheet formulas", () => {
    const base = { id: "1", status: "approved" as const, revision: 1, driver: '=HYPERLINK("https://bad")', reference: "1,2", date: "2024-01-01", currency: "GBP" as const, amountMinor: 1050, details: "\t+SUM(1,2)", createdAt: "2024-01-01T00:00:00.000Z", createdBy: "u" };
    const csv = invoiceCsv([base, { ...base, status: "draft", driver: "unapproved" }]);
    expect(csv).toContain("\"'=HYPERLINK(\"\"https://bad\"\")\"");
    expect(csv).toContain("\"1,2\"");
    expect(csv).toContain("\"'\t+SUM(1,2)\"");
    expect(csv).not.toContain("unapproved");
  });
});
