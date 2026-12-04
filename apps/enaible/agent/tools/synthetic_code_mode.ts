import { defineTool } from "eve/tools";
import { z } from "zod";
import { environment } from "../sandbox";
import { reserveEveCodeExecution } from "../../lib/eve-access";
import { documentIdSchema } from "../../lib/agent-schemas";
import { executeSyntheticCode, syntheticCodeInput, syntheticCodeOutput } from "../../lib/synthetic-code-mode";

const callerSchema = z.object({
  authenticator: z.literal("enaible"),
  principalType: z.literal("user"),
  principalId: documentIdSchema,
  attributes: z.object({ tenantId: documentIdSchema }).passthrough(),
}).passthrough();

export default defineTool({
  description: "Synthetic demo only: execute a JavaScript async function (tools) in an isolated sandbox. Use tools.readAmounts() and tools.sumPence(values), then return { totalPence }. Never use real data.",
  availableInSubagents: false,
  inputSchema: syntheticCodeInput,
  outputSchema: syntheticCodeOutput,
  async execute(input, ctx) {
    if (process.env.ENAIBLE_EVE_TENANT_DEMO !== "true" || process.env.ENAIBLE_EVE_CODE_MODE_DEMO !== "true") {
      throw new Error("Synthetic Code Mode is disabled.");
    }
    const caller = callerSchema.safeParse(ctx.session.auth.current);
    if (!caller.success) throw new Error("Synthetic Code Mode requires an authenticated EnAIble demo session.");
    const parsed = syntheticCodeInput.parse(input);
    await reserveEveCodeExecution({ tenantId: caller.data.attributes.tenantId, uid: caller.data.principalId });
    return executeSyntheticCode(parsed, await ctx.getSandbox(environment));
  },
});
