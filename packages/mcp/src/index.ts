// Launch a local stdio MCP server without writing protocol output to stdout.
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { EnaibleService } from "./firestore.js";
import { registerMemberTools } from "./tools/members.js";
import { registerSchemaTools } from "./tools/schema.js";

const service = new EnaibleService(process.env.ENAIBLE_MCP_URL || "http://localhost:3003", process.env.ENAIBLE_MCP_TOKEN || "");
void serveStdio(() => {
  const server = new McpServer({ name: "enaible-local", version: "1.0.0" });
  registerMemberTools(server, service);
  registerSchemaTools(server);
  return server;
});
