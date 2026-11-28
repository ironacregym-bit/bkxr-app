import { z } from "zod";

export const agentIdSchema = z.enum(["workout-builder"]);
export type AgentId = z.infer<typeof agentIdSchema>;

export const agents: Record<AgentId, { name: string; monthlyPriceGbp: number }> = {
  "workout-builder": { name: "Workout builder", monthlyPriceGbp: 5 },
};
