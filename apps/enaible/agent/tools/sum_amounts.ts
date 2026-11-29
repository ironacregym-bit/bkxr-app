import { defineTool } from "eve/tools";
import { z } from "zod";

export const sumAmountsInput = z.object({
  amountsPence: z.array(z.number().int().min(0).max(100_000_000)).min(1).max(100),
}).strict();

export function sumAmounts({ amountsPence }: z.infer<typeof sumAmountsInput>) {
  return { totalPence: amountsPence.reduce((total, amount) => total + amount, 0) };
}

export default defineTool({
  description: "Add synthetic amounts in whole pence for demonstration; this does not create invoices or make payments.",
  inputSchema: sumAmountsInput,
  outputSchema: z.object({ totalPence: z.number().int() }).strict(),
  execute: sumAmounts,
});
