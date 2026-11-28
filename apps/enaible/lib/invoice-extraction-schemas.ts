import { z } from "zod";
import { invoiceInputSchema, parseAmount } from "./invoice-schemas";

export const invoiceExtractionRequestSchema = z.object({
  text: z.string().trim().min(1).max(20000),
  confirmSendToGoogle: z.literal(true),
}).strict();

const suggestionSchema = z.object({
  value: z.string().trim().min(1).max(4000),
  evidence: z.string().trim().min(1).max(500),
}).strict().nullable();

export const invoiceExtractionResultSchema = z.object({
  driver: suggestionSchema,
  reference: suggestionSchema,
  date: suggestionSchema,
  currency: suggestionSchema,
  amount: suggestionSchema,
  details: suggestionSchema,
}).strict();

export type InvoiceSuggestions = z.infer<typeof invoiceExtractionResultSchema>;
export type InvoiceSuggestionField = keyof InvoiceSuggestions;

export function verifyInvoiceSuggestions(text: string, suggestions: InvoiceSuggestions) {
  const result: InvoiceSuggestions = { driver: null, reference: null, date: null, currency: null, amount: null, details: null };
  const omitted: InvoiceSuggestionField[] = [];
  const fields: InvoiceSuggestionField[] = ["driver", "reference", "date", "currency", "amount", "details"];
  for (const field of fields) {
    const candidate = suggestions[field];
    if (!candidate) continue;
    let valid = text.includes(candidate.evidence) && candidate.evidence.includes(candidate.value);
    if (valid) {
      if (field === "driver" || field === "reference" || field === "date" || field === "currency" || field === "details") {
        valid = invoiceInputSchema.shape[field].safeParse(candidate.value).success;
      } else {
        try { parseAmount(candidate.value); } catch { valid = false; }
      }
    }
    if (valid) result[field] = candidate;
    else omitted.push(field);
  }
  return { suggestions: result, omitted };
}
