import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createHash } from "crypto";
import type { NextApiRequest } from "next";

const mocks = vi.hoisted(() => ({ findKnowledge: vi.fn(), tenantGet: vi.fn(), keyGet: vi.fn() }));
vi.mock("./knowledge-store", () => ({ findKnowledge: mocks.findKnowledge }));
vi.mock("./server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  adminDb: { collection: () => ({ doc: () => ({ get: mocks.tenantGet, collection: () => ({ doc: () => ({ get: mocks.keyGet }) }) }) }) },
}));
import { createKnowledgeMcpServer, searchKnowledgeViaMcp } from "./knowledge-mcp";
import { createKnowledgeKey, parseKnowledgeKey, requireKnowledgeKey } from "./knowledge-mcp-key";

beforeEach(() => vi.clearAllMocks());

describe("knowledge MCP", () => {
  it("uses an MCP client and binds search to the server's tenant", async () => {
    mocks.findKnowledge.mockResolvedValue([{ id: "doc1", title: "Plan", excerpt: "Squats" }]);
    expect(await searchKnowledgeViaMcp("tenant-a", "squats")).toEqual([{ id: "doc1", title: "Plan", excerpt: "Squats" }]);
    expect(mocks.findKnowledge).toHaveBeenCalledWith("tenant-a", "squats");
  });
  it("exposes only read search and rejects a client-supplied tenant", async () => {
    const server = createKnowledgeMcpServer("tenant-a");
    const client = new Client({ name: "test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(["search_knowledge"]);
      const result = await client.callTool({ name: "search_knowledge", arguments: { query: "test", tenantId: "tenant-b" } });
      expect(result.isError).toBe(true);
      expect(mocks.findKnowledge).not.toHaveBeenCalled();
    } finally { await client.close(); await server.close(); }
  });
  it("accepts only matching active read keys and rejects email keys, revocation and archived tenants", async () => {
    const generated = createKnowledgeKey("tenant-a");
    const parsed = parseKnowledgeKey(generated.token)!;
    expect(parseKnowledgeKey(generated.token.replace(/^erk_/, "eak_"))).toBeNull();
    const record = { tenantId: "tenant-a", keyId: parsed.keyId, scope: "knowledge:read", secretHash: createHash("sha256").update(parsed.secret).digest("hex") };
    const tenant = (status: string) => ({ exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : status });
    const key = (data: object) => ({ exists: true, data: () => data });
    const req = { headers: { authorization: `Bearer ${generated.token}` } } as NextApiRequest;
    mocks.tenantGet.mockResolvedValue(tenant("active"));
    mocks.keyGet.mockResolvedValue(key(record));
    expect(await requireKnowledgeKey(req)).toEqual({ tenantId: "tenant-a" });
    for (const badRecord of [{ ...record, revokedAt: "now" }, { ...record, tenantId: "tenant-b" }, { ...record, scope: "email:send" }, { ...record, secretHash: "0".repeat(64) }]) {
      mocks.keyGet.mockResolvedValue(key(badRecord));
      await expect(requireKnowledgeKey(req)).rejects.toMatchObject({ statusCode: 401 });
    }
    mocks.keyGet.mockResolvedValue(key(record));
    mocks.tenantGet.mockResolvedValue(tenant("archived"));
    await expect(requireKnowledgeKey(req)).rejects.toMatchObject({ statusCode: 401 });
  });
});
