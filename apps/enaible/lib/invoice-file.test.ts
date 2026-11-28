import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { zipSync } from "fflate";
vi.mock("./program-file", () => ({ readProgramFile: vi.fn().mockResolvedValue("Invoice text") }));
import { readInvoiceFile } from "./invoice-file";

describe("invoice source files", () => {
  it("reads CSV quoted fields and PDF as reviewable text", async () => {
    const csv = await readInvoiceFile(new File(['Driver,Amount\n"Smith, Pat",12.50'], "test.csv"));
    expect(csv).toEqual({ kind: "table", headers: ["Driver", "Amount"], rows: [["Smith, Pat", "12.50"]] });
    expect(await readInvoiceFile(new File(["pdf"], "test.pdf"))).toEqual({ kind: "text", text: "Invoice text" });
  });
  it("reads an XLSX workbook with one sheet", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Invoices");
    sheet.addRow(["Driver", "Amount"]);
    sheet.addRow(["Pat", 25]);
    const buffer = await workbook.xlsx.writeBuffer();
    const result = await readInvoiceFile(new File([buffer], "invoices.xlsx"));
    expect(result).toEqual({ kind: "table", headers: ["Driver", "Amount"], rows: [["Pat", "25"]] });
  });
  it("rejects formulas and multiple sheets instead of evaluating them", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("One");
    sheet.addRow(["Driver", "Amount"]);
    sheet.addRow(["Pat", { formula: "1+1", result: 2 }]);
    const file = async () => new File([await workbook.xlsx.writeBuffer()], "file.xlsx");
    await expect(readInvoiceFile(await file())).rejects.toThrow("Formula");
    workbook.addWorksheet("Two");
    await expect(readInvoiceFile(await file())).rejects.toThrow("exactly one worksheet");
  });
  it("rejects malformed, oversized and header-only files", async () => {
    await expect(readInvoiceFile(new File(["not a zip"], "bad.xlsx"))).rejects.toThrow();
    await expect(readInvoiceFile(new File([new Uint8Array(2_000_001)], "big.csv"))).rejects.toThrow("2 MB");
    await expect(readInvoiceFile(new File(["Driver,Amount"], "empty.csv"))).rejects.toThrow("header");
  });
  it("rejects compressed files whose actual expansion exceeds limits or disagrees with the directory", async () => {
    const bomb = zipSync({ "data.xml": new Uint8Array(5_000_001).fill(65) });
    await expect(readInvoiceFile(new File([bomb], "bomb.xlsx"))).rejects.toThrow("oversized");
    const zip = zipSync({ "data.xml": new TextEncoder().encode("data") });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = 0; i < zip.length - 46; i++) {
      if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 1, true); break; }
    }
    await expect(readInvoiceFile(new File([zip], "invalid.xlsx"))).rejects.toThrow("entry size");
  });
});
