// Describe the intentionally exposed member view, not arbitrary Firestore data.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerSchemaTools(server: McpServer) {
  server.registerTool("list_collections", {
    description: "List data views exposed by this EnAIble MCP adapter, not all Firestore collections.",
    inputSchema: z.object({}).strict(), annotations: { readOnlyHint: true },
  }, async () => {
    console.error("[mcp] list_collections");
    return { content: [{ type: "text", text: JSON.stringify(["members"]) }] };
  });
  server.registerTool("get_firestore_schema", {
    description: "Describe the supported members API view; does not inspect arbitrary Firestore documents.",
    inputSchema: z.object({ collection: z.literal("members") }).strict(), annotations: { readOnlyHint: true },
  }, async () => {
    console.error("[mcp] get_firestore_schema");
    return { content: [{ type: "text", text: JSON.stringify({ collection: "members", source: "EnAIble organisation API view", fields: { userId: "string", email: "string | null", role: "string" } }) }] };
  });
}
