import type { NextApiRequest, NextApiResponse } from "next";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ApiError, sendApiError } from "@/lib/server-auth";
import { requireKnowledgeKey } from "@/lib/knowledge-mcp-key";
import { createKnowledgeMcpServer } from "@/lib/knowledge-mcp";

export const config = { api: { bodyParser: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const { tenantId } = await requireKnowledgeKey(req);
    const server = createKnowledgeMcpServer(tenantId);
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true, maxRequestBodySize: 64 * 1024, sessionIdGenerator: undefined,
    });
    await server.connect(transport);
    try { await transport.handleRequest(req, res); }
    finally { await server.close(); }
  } catch (error) {
    if (res.headersSent) { console.error("[EnAIble knowledge MCP]", error); return; }
    if (error instanceof ApiError && error.statusCode === 401) res.setHeader("WWW-Authenticate", 'Bearer realm="EnAIble knowledge MCP"');
    return sendApiError(res, error, "Knowledge MCP request failed");
  }
}
