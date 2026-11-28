import { parse } from "csv-parse/sync";
import { Inflate } from "fflate";
import { readProgramFile } from "./program-file";

export type InvoiceFile = { kind: "table"; headers: string[]; rows: string[][] } | { kind: "text"; text: string };

function assertZipBounds(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0 || view.getUint16(eocd + 4, true) !== 0 || view.getUint16(eocd + 6, true) !== 0) throw new Error("Invalid or multi-part Excel file.");
  const count = view.getUint16(eocd + 10, true);
  const size = view.getUint32(eocd + 12, true);
  const offset = view.getUint32(eocd + 16, true);
  if (count === 0 || count > 200 || count !== view.getUint16(eocd + 8, true) || offset + size !== eocd) throw new Error("Excel file is too complex or invalid.");
  let total = 0;
  let cursor = offset;
  const spans: { start: number; end: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > eocd || view.getUint32(cursor, true) !== 0x02014b50) throw new Error("Invalid Excel directory.");
    const flags = view.getUint16(cursor + 8, true);
    const compressed = view.getUint32(cursor + 20, true);
    const expanded = view.getUint32(cursor + 24, true);
    const method = view.getUint16(cursor + 10, true);
    const local = view.getUint32(cursor + 42, true);
    const next = cursor + 46 + view.getUint16(cursor + 28, true) + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
    if ((flags & 1) || compressed === 0xffffffff || expanded === 0xffffffff || next > eocd || expanded > 5_000_000 || ![0, 8].includes(method)) throw new Error("Encrypted, oversized or unsupported Excel files are not supported.");
    if (local + 30 > offset || view.getUint32(local, true) !== 0x04034b50 || view.getUint16(local + 6, true) !== flags || view.getUint16(local + 8, true) !== method) throw new Error("Invalid Excel entry.");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const end = start + compressed;
    if (start > offset || end > offset || spans.some((span) => local < span.end && end > span.start)) throw new Error("Invalid Excel entry boundaries.");
    spans.push({ start: local, end });
    let actual = 0;
    if (method === 0) actual = compressed;
    else {
      try {
        const inflater = new Inflate((chunk) => {
          actual += chunk.length;
          if (actual > 5_000_000) throw new Error("Excel contents exceed the size limit.");
        });
        if (compressed === 0) inflater.push(new Uint8Array(), true);
        for (let position = start; position < end; position += 256) inflater.push(bytes.subarray(position, Math.min(end, position + 256)), position + 256 >= end);
      } catch {
        throw new Error("Invalid or oversized Excel contents.");
      }
    }
    if (actual !== expanded) throw new Error("Invalid Excel entry size.");
    total += expanded;
    if (total > 15_000_000) throw new Error("Excel contents exceed the size limit.");
    cursor = next;
  }
  if (cursor !== eocd) throw new Error("Invalid Excel directory.");
}

function table(rows: string[][]): InvoiceFile {
  if (rows.length < 2 || rows.length > 251 || rows.some((row) => row.length > 40 || row.some((value) => value.length > 4000))) {
    throw new Error("A spreadsheet must have a header, 1–250 rows, at most 40 columns and cells up to 4,000 characters.");
  }
  const width = Math.max(...rows.map((row) => row.length));
  const headers = rows[0].map((name, index) => name.trim() || `Column ${index + 1}`);
  while (headers.length < width) headers.push(`Column ${headers.length + 1}`);
  return { kind: "table", headers, rows: rows.slice(1).map((row) => Array.from({ length: width }, (_, index) => row[index] || "")) };
}

export async function readInvoiceFile(file: File): Promise<InvoiceFile> {
  if (/\.pdf$/i.test(file.name)) return { kind: "text", text: await readProgramFile(file) };
  if (file.size > 2_000_000) throw new Error("Spreadsheet files must be no larger than 2 MB.");
  if (/\.csv$/i.test(file.name)) {
    const text = await file.text();
    if (text.includes("\0")) throw new Error("CSV must be plain text.");
    try { return table(parse(text, { bom: true, skip_empty_lines: true, relax_column_count: true, max_record_size: 160000 })); }
    catch (error) {
      if (error instanceof Error && error.message.startsWith("A spreadsheet")) throw error;
      throw new Error("Could not read the CSV. Check the file format.");
    }
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Choose a CSV, XLSX or text-based PDF.");
  const buffer = await file.arrayBuffer();
  assertZipBounds(new Uint8Array(buffer));
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(buffer); }
  catch { throw new Error("Could not read the XLSX file. It may be invalid or encrypted."); }
  if (workbook.worksheets.length !== 1) throw new Error("XLSX files must contain exactly one worksheet.");
  const sheet = workbook.worksheets[0];
  if (sheet.rowCount > 251 || sheet.columnCount > 40) throw new Error("A spreadsheet must have a header, 1–250 rows, at most 40 columns and cells up to 4,000 characters.");
  const rows: string[][] = [];
  for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const cells: string[] = [];
    for (let column = 1; column <= sheet.columnCount; column++) {
      const value = row.getCell(column).value;
      if (value === null) cells.push("");
      else if (typeof value === "string" || typeof value === "number") cells.push(String(value));
      else if (value instanceof Date && !Number.isNaN(value.getTime())) cells.push(value.toISOString().slice(0, 10));
      else throw new Error("Formula, rich-text and other complex spreadsheet cells are not supported. Export values only.");
    }
    if (cells.some((cell) => cell.trim())) rows.push(cells);
  }
  return table(rows);
}
