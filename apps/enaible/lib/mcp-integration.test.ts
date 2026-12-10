// Exercise the tenant, expiry, idempotency and human-approval boundaries.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  let queue = Promise.resolve();
  function snapshot(path: string) {
    const data = docs.get(path);
    return { exists: !!data, data: () => data, get: (field: string) => data?.[field] };
  }
  function ref(path: string): any {
    return {
      path, collection: (name: string) => collection(`${path}/${name}`),
      get: async () => snapshot(path),
      update: async (value: Record<string, unknown>) => {
        const current = docs.get(path);
        if (!current) throw new Error("Missing record");
        docs.set(path, { ...current, ...value });
      },
    };
  }
  function collection(path: string): any {
    return { doc: (id: string) => ref(`${path}/${id}`) };
  }
  const db = {
    collection,
    runTransaction: async (fn: (tx: any) => Promise<unknown>) => {
      let release!: () => void;
      const previous = queue;
      queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await fn({
          get: async (reference: { path: string }) => snapshot(reference.path),
          create: (reference: { path: string }, value: Record<string, unknown>) => {
            if (docs.has(reference.path)) throw new Error("Already exists");
            docs.set(reference.path, value);
          },
          update: (reference: { path: string }, value: Record<string, unknown>) => {
            const current = docs.get(reference.path);
            if (!current) throw new Error("Missing record");
            docs.set(reference.path, { ...current, ...value });
          },
        });
      } finally { release(); }
    },
  };
  return { db, docs, invite: vi.fn(), change: vi.fn() };
});

vi.mock("./server-auth", () => ({
  adminDb: fake.db,
  ApiError: class ApiError extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
}));
vi.mock("./membership", async (importOriginal) => {
  const original = await importOriginal<typeof import("./membership")>();
  return { ...original, createInvitation: fake.invite, changeMembership: fake.change };
});

import { createMcpConnection, requireMcpContext } from "./mcp-auth";
import { approveProposal, createProposal, readProposal } from "./mcp-proposals";

const context = { uid: "manager", tenantId: "tenant-a", tenantName: "A", role: "owner" as const, email: null, name: null };
const request = { requestId: "d6756247-70dd-47bc-b961-bf15e3bb961e", action: { action: "remove" as const, userId: "member" } };
const tenantPath = "enaible_tenants/tenant-a";

beforeEach(() => {
  fake.docs.clear();
  vi.clearAllMocks();
  fake.docs.set(tenantPath, { tenantId: "tenant-a", name: "A", status: "active" });
  fake.docs.set(`${tenantPath}/members/manager`, { tenantId: "tenant-a", userId: "manager", role: "owner" });
  fake.docs.set(`${tenantPath}/members/member`, { tenantId: "tenant-a", userId: "member", email: "member@example.test", role: "operator" });
});

describe("MCP connection and approval", () => {
  it("hashes tokens, expires them, and checks current membership on every call", async () => {
    const { token } = await createMcpConnection(context);
    expect([...fake.docs.keys()].some((key) => key.includes(token))).toBe(false);
    const resolved = await requireMcpContext(`Bearer ${token}`);
    expect(resolved.tenantId).toBe("tenant-a");
    expect(resolved.workflowMaxRead).toBe(false);
    const scoped = await createMcpConnection(context, { workflowMaxRead: true });
    expect((await requireMcpContext(`Bearer ${scoped.token}`)).workflowMaxRead).toBe(true);
    fake.docs.set(`${tenantPath}/members/manager`, { tenantId: "tenant-b", userId: "manager", role: "owner" });
    await expect(requireMcpContext(`Bearer ${token}`)).rejects.toMatchObject({ statusCode: 403 });
    fake.docs.set(`${tenantPath}/members/manager`, { tenantId: "tenant-a", userId: "manager", role: "owner" });
    const connection = [...fake.docs.entries()].find(([key]) => key.startsWith("enaible_mcp_connections/"))!;
    fake.docs.set(connection[0], { ...connection[1], expiresAt: Date.now() - 1 });
    await expect(requireMcpContext(`Bearer ${token}`)).rejects.toMatchObject({ statusCode: 401 });
    await expect(requireMcpContext("Bearer invalid")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("does not mutate membership until the creator approves and runs a proposal at most once", async () => {
    const proposal = await createProposal(context, request);
    expect(fake.change).not.toHaveBeenCalled();
    expect(await createProposal(context, request)).toEqual(proposal);
    await expect(createProposal(context, { ...request, action: { action: "remove", userId: "other" } })).rejects.toMatchObject({ statusCode: 409 });
    await expect(readProposal({ ...context, tenantId: "tenant-b" }, proposal.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(approveProposal({ ...context, uid: "other" }, proposal.id)).rejects.toMatchObject({ statusCode: 404 });
    const outcomes = await Promise.allSettled([approveProposal(context, proposal.id), approveProposal(context, proposal.id)]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(fake.change).toHaveBeenCalledTimes(1);
    expect((await createProposal(context, request)).state).toBe("completed");
  });

  it("rejects expired proposals and lost administrator access before mutation", async () => {
    const { id } = await createProposal(context, request);
    const path = `${tenantPath}/enaible_mcp_proposals/${id}`;
    fake.docs.set(path, { ...fake.docs.get(path)!, expiresAt: Date.now() - 1 });
    await expect(approveProposal(context, id)).rejects.toMatchObject({ statusCode: 409 });
    fake.docs.set(path, { ...fake.docs.get(path)!, expiresAt: Date.now() + 60_000 });
    fake.docs.set(`${tenantPath}/members/manager`, { tenantId: "tenant-a", userId: "manager", role: "operator" });
    await expect(approveProposal(context, id)).rejects.toMatchObject({ statusCode: 403 });
    expect(fake.change).not.toHaveBeenCalled();
  });

  it("rejects approval if the target membership changed after the proposal", async () => {
    const { id } = await createProposal(context, request);
    fake.docs.set(`${tenantPath}/members/member`, { tenantId: "tenant-a", userId: "member", email: "member@example.test", role: "administrator" });
    await expect(approveProposal(context, id)).rejects.toMatchObject({ statusCode: 409 });
    expect(fake.change).not.toHaveBeenCalled();
  });
});
