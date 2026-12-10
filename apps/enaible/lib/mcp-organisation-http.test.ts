// Verify the stateless HTTP endpoint with a real MCP client and synthetic services.
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), list: vi.fn(), propose: vi.fn(), workflowClient: vi.fn(), workflowList: vi.fn(), workflowGet: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number }) => res.status(error.statusCode || 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/mcp-auth", () => ({ requireMcpContext: mocks.auth }));
vi.mock("@/lib/workflowmax-connection", () => ({ workflowMaxClient: mocks.workflowClient }));
vi.mock("@/lib/membership", () => ({ listMemberships: mocks.list }));
vi.mock("@/lib/mcp-proposals", async () => {
  const { z } = await import("zod");
  return {
    proposalRequestSchema: z.object({ requestId: z.uuid(), action: z.unknown() }).strict(),
    createProposal: mocks.propose,
  };
});

import handler from "../pages/api/mcp-organisation";
import { ApiError } from "./server-auth";

let server: Server | undefined;
afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined; vi.unstubAllEnvs(); vi.clearAllMocks();
});

it("authenticates each MCP request and requires independent approval for changes", async () => {
  vi.stubEnv("ENAIBLE_URL", "https://enaible.example.test");
  const actor = { uid: "manager", tenantId: "tenant-a", role: "owner", workflowMaxRead: true };
  mocks.auth.mockImplementation(async (header) => {
    if (header === "Bearer normal-token") return { ...actor, workflowMaxRead: false };
    if (header !== "Bearer valid-token") throw new ApiError(401, "Authentication required.");
    return actor;
  });
  mocks.list.mockResolvedValue({ members: [{ userId: "member", email: "member@example.test", role: "operator" }] });
  mocks.propose.mockResolvedValue({ id: "a".repeat(64), state: "pending" });
  mocks.workflowClient.mockResolvedValue({ list: mocks.workflowList, getById: mocks.workflowGet });
  mocks.workflowList.mockResolvedValue({ data: [{ name: "Example client" }] });
  mocks.workflowGet.mockResolvedValue({ data: { name: "Example client" } });
  server = createServer((req, res) => {
    const nextRes = Object.assign(res, {
      status(code: number) { res.statusCode = code; return nextRes; },
      json(body: unknown) { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); return nextRes; },
    });
    void handler(req as NextApiRequest, nextRes as unknown as NextApiResponse);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test address");
  const url = new URL(`http://127.0.0.1:${address.port}/api/mcp-organisation`);
  const unauthenticated = await fetch(url, { method: "POST" });
  expect(unauthenticated.status).toBe(401);
  const crossOrigin = await fetch(url, { method: "POST", headers: { origin: "https://attacker.example", authorization: "Bearer valid-token" } });
  expect(crossOrigin.status).toBe(403);
  const tooLarge = await fetch(url, { method: "POST", headers: { authorization: "Bearer valid-token", "content-type": "application/json" }, body: "x".repeat(65537) });
  expect(tooLarge.status).toBe(413);

  const client = new Client({ name: "integration-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: "Bearer valid-token" } } });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toContain("list_members");
    expect(tools.tools.map((tool) => tool.name)).toContain("workflowmax_list");
    const records = await client.callTool({ name: "workflowmax_list", arguments: { resource: "clients", page: 1 } });
    expect(records.isError).not.toBe(true);
    expect(mocks.workflowClient).toHaveBeenCalledWith(actor);
    expect(mocks.workflowList).toHaveBeenCalledWith({ resource: "clients", page: 1 });
    const invalid = await client.callTool({ name: "workflowmax_get", arguments: { resource: "contacts", id: "../other" } });
    expect(invalid.isError).toBe(true);
    expect(mocks.workflowGet).not.toHaveBeenCalled();
    const members = await client.callTool({ name: "list_members", arguments: {} });
    expect(members.isError).not.toBe(true);
    expect(mocks.list).toHaveBeenCalledWith(actor);
    const unconfirmed = await client.callTool({
      name: "delete_member", arguments: { userId: "member", requestId: "d6756247-70dd-47bc-b961-bf15e3bb961e" },
    });
    expect(unconfirmed.isError).toBe(true);
    expect(mocks.propose).not.toHaveBeenCalled();
    const proposed = await client.callTool({
      name: "delete_member",
      arguments: { userId: "member", requestId: "d6756247-70dd-47bc-b961-bf15e3bb961e", confirm: true },
    });
    expect(proposed.isError).not.toBe(true);
    expect(mocks.propose).toHaveBeenCalledWith(actor, {
      requestId: "d6756247-70dd-47bc-b961-bf15e3bb961e", action: { action: "remove", userId: "member" },
    });
    expect(JSON.stringify(proposed.content)).toContain(`https://enaible.example.test/mcp-approval/${"a".repeat(64)}`);
    expect(mocks.auth.mock.calls.length).toBeGreaterThanOrEqual(4);
    const limited = new Client({ name: "limited-test", version: "1.0.0" });
    try {
      await limited.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: "Bearer normal-token" } } }));
      expect((await limited.listTools()).tools.map((tool) => tool.name)).not.toContain("workflowmax_list");
    } finally { await limited.close(); }
    mocks.auth.mockRejectedValueOnce(new ApiError(401, "Connection expired."));
    const expired = await fetch(url, { method: "POST", headers: { authorization: "Bearer valid-token" } });
    expect(expired.status).toBe(401);
  } finally { await client.close(); }
});
