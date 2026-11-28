import { z } from "zod";
import { documentIdSchema } from "./agent-schemas";

const invoiceDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid date.");

export const invoiceInputSchema = z.object({
  driver: z.string().trim().min(1).max(120),
  reference: z.string().trim().min(1).max(100),
  date: invoiceDate,
  currency: z.enum(["GBP", "EUR", "USD"]),
  amountMinor: z.number().int().min(0).max(100_000_000),
  details: z.string().trim().max(4000),
}).strict();
export const invoiceCreateSchema = z.object({ invoice: invoiceInputSchema }).strict();
export const invoiceUpdateSchema = z.object({ id: documentIdSchema, revision: z.number().int().min(1).max(1000000), invoice: invoiceInputSchema }).strict();
export const invoiceApprovalSchema = z.object({ id: documentIdSchema, revision: z.number().int().min(1).max(1000000) }).strict();
export const invoiceDeleteSchema = z.object({ id: documentIdSchema }).strict();
export type InvoiceInput = z.infer<typeof invoiceInputSchema>;
export type Invoice = InvoiceInput & { id: string; status: "draft" | "approved"; revision: number; createdAt: string; createdBy: string };

export function parseAmount(value: string) {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error("Enter a non-negative amount with up to two decimal places, without symbols or commas.");
  const minor = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  if (minor > 100_000_000) throw new Error("Amount exceeds the supported limit.");
  return minor;
}

export function formatAmount(amountMinor: number) {
  return `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, "0")}`;
}
