// Register organisation membership tools; changes create approval requests only.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ApiRequestError, type MemberService } from "../firestore.js";

const userId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const requestId = z.uuid().describe("Stable UUID for this proposal; reuse when retrying.");
const role = z.enum(["administrator", "operator", "approver", "read_only"]);
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
function failed(tool: string, error: unknown) {
  const message = error instanceof ApiRequestError
    ? `EnAIble returned HTTP ${error.status}. Check the connection, permissions, or proposal input.`
    : "Request failed. Check the server connection and logs.";
  console.error(`[mcp] ${tool} failed`, error instanceof ApiRequestError ? `HTTP ${error.status}` : error instanceof Error ? error.name : "UnknownError");
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

export function registerMemberTools(server: McpServer, service: MemberService) {
  server.registerTool("list_members", {
    description: "List members of the connected EnAIble organisation.",
    inputSchema: z.object({}).strict(), annotations: { readOnlyHint: true },
  }, async () => {
    console.error("[mcp] list_members");
    try { return text(await service.listMembers()); } catch (error) { return failed("list_members", error); }
  });
  server.registerTool("get_member", {
    description: "Find a member by user ID in the connected organisation.",
    inputSchema: z.object({ userId }).strict(), annotations: { readOnlyHint: true },
  }, async ({ userId: id }) => {
    console.error("[mcp] get_member");
    try {
      const member = (await service.listMembers()).find((item) => item.userId === id);
      return member ? text(member) : { isError: true, content: [{ type: "text", text: "Member not found." }] };
    } catch (error) { return failed("get_member", error); }
  });
  server.registerTool("create_member", {
    description: "Propose an invitation. A signed-in human must review and approve it in EnAIble; no member is created by this call.",
    inputSchema: z.object({ email: z.string().trim().email().max(254), role, requestId }).strict(),
    annotations: { readOnlyHint: false, idempotentHint: true },
  }, async ({ email, role: memberRole, requestId: request }) => {
    console.error("[mcp] create_member proposal");
    try { return text(await service.propose(request, { action: "invite", invitation: { email, role: memberRole } })); }
    catch (error) { return failed("create_member", error); }
  });
  server.registerTool("update_member", {
    description: "Propose a role change for separate human approval in EnAIble.",
    inputSchema: z.object({ userId, role, requestId }).strict(),
    annotations: { readOnlyHint: false, idempotentHint: true },
  }, async ({ userId: id, role: memberRole, requestId: request }) => {
    console.error("[mcp] update_member proposal");
    try { return text(await service.propose(request, { action: "role", userId: id, role: memberRole })); }
    catch (error) { return failed("update_member", error); }
  });
  server.registerTool("delete_member", {
    description: "Propose removing a member; a human must separately approve it in EnAIble.",
    inputSchema: z.object({ userId, requestId, confirm: z.literal(true) }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async ({ userId: id, requestId: request }) => {
    console.error("[mcp] delete_member proposal");
    try { return text(await service.propose(request, { action: "remove", userId: id })); }
    catch (error) { return failed("delete_member", error); }
  });
}
