import { agentDraftInputSchema, type AgentDraftInput } from "./agent-drafts-schema";

export type AgentTemplateFile = {
  path: string;
  content: string;
};

export function generateAgentTemplate(input: AgentDraftInput): AgentTemplateFile[] {
  const draft = agentDraftInputSchema.parse(input);
  // User-authored text stays in the instructions file, never in executable source.
  return [
    {
      path: "agent/agent.ts",
      content: `import { defineAgent } from "eve";

export default defineAgent({
  model: "google/gemini-2.5-flash",
  modelContextWindowTokens: 32000,
  defaultTools: false,
});
`,
    },
    {
      path: "agent/instructions.md",
      content: `# Agent instructions

Name: ${JSON.stringify(draft.name)}
Description: ${JSON.stringify(draft.description)}

${draft.instructions}
`,
    },
    {
      path: "agent/channels/eve.ts",
      content: `import { eveChannel } from "eve/channels/eve";

// Keep session requests denied until application authentication is configured.
export default eveChannel({ auth: [] });
`,
    },
  ];
}
