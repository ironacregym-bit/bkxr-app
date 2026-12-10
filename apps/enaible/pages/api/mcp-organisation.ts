// Serve the organisation tools over authenticated, stateless MCP HTTP.
import type { NextApiRequest, NextApiResponse } from "next";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { registerMemberTools } from "@pt/mcp/members";
import { registerSchemaTools } from "@pt/mcp/schema";
import { requireMcpContext } from "@/lib/mcp-auth";
import { listMemberships } from "@/lib/membership";
import { createProposal, proposalRequestSchema } from "@/lib/mcp-proposals";
import { registerWorkflowMaxTools } from "@/lib/workflowmax-mcp";
import { ApiError, sendApiError } from "@/lib/server-auth";

export const config = { api: { bodyParser: false } };

function applicationOrigin(): string {
  const raw = process.env.ENAIBLE_URL;
  if (!raw) throw new Error("ENAIBLE_URL must be configured.");
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
    throw new Error("ENAIBLE_URL must be an HTTPS origin or a local HTTP origin.");
  }
  return url.origin;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const origin = applicationOrigin();
    if (req.headers.origin && req.headers.origin !== origin) throw new ApiError(403, "Invalid request origin.");
    const context = await requireMcpContext(req.headers.authorization);
    const service = {
      async listMembers() { return (await listMemberships(context)).members; },
      async propose(requestId: string, action: unknown) {
        const parsed = proposalRequestSchema.safeParse({ requestId, action });
        if (!parsed.success) throw new ApiError(400, "Invalid proposal.");
        const proposal = await createProposal(context, parsed.data);
        return { approvalUrl: `${origin}/mcp-approval/${proposal.id}`, status: proposal.state };
      },
    };
    const mcp = createMcpHandler(() => {
      const server = new McpServer({ name: "enaible-organisation", version: "1.0.0" });
      registerMemberTools(server, service);
      registerSchemaTools(server);
      if (context.workflowMaxRead) registerWorkflowMaxTools(server, context);
      return server;
    }, { maxRequestBodySize: 64 * 1024 });
    try {
      await toNodeHandler(mcp, { maxRequestBodySize: 64 * 1024 })(req, res);
    } finally {
      await mcp.close();
    }
  } catch (error) {
    if (res.headersSent) {
      console.error("[EnAIble organisation MCP] response failed", error instanceof Error ? error.name : "UnknownError");
      return;
    }
    if (error instanceof ApiError && error.statusCode === 401) res.setHeader("WWW-Authenticate", 'Bearer realm="EnAIble organisation MCP"');
    return sendApiError(res, error, "Could not serve MCP request.");
  }
}
