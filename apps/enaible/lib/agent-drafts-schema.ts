import { z } from "zod";
import { documentIdSchema } from "./agent-schemas";

export const agentDraftInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500),
  instructions: z.string().trim().min(1).max(6000),
}).strict();

export const agentDraftActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), draft: agentDraftInputSchema }).strict(),
  z.object({ action: z.literal("update"), id: documentIdSchema, revision: z.number().int().min(1).max(1000000), draft: agentDraftInputSchema }).strict(),
  z.object({ action: z.literal("delete"), id: documentIdSchema, revision: z.number().int().min(1).max(1000000) }).strict(),
]);

export type AgentDraftInput = z.infer<typeof agentDraftInputSchema>;
export type AgentDraftAction = z.infer<typeof agentDraftActionSchema>;
export type AgentDraft = AgentDraftInput & {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
