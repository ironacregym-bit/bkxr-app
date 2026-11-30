import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ collection: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  adminDb: { collection: mocks.collection, runTransaction: mocks.transaction },
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
}));
import { changeAgentDraft, listAgentDrafts } from "./agent-drafts";
import { agentDraftActionSchema } from "./agent-drafts-schema";

type Data = Record<string, unknown>;
const records = new Map<string, Data>();
let sequence = 0;
const snap = (path: string) => ({
  id: path.split("/").pop()!, exists: records.has(path),
  data: () => records.get(path), get: (name: string) => records.get(path)?.[name],
});
function collection(path: string) {
  return {
    doc: (id = `auto-${++sequence}`) => ref(`${path}/${id}`),
    where: (_field: string, _op: string, tenantId: string) => ({
      limit: (limit: number) => ({
        path, tenantId, limit,
        get: async () => query(path, tenantId, limit),
      }),
    }),
  };
}
function query(path: string, tenantId: string, limit: number) {
  const docs = [...records.entries()].filter(([key, data]) => key.startsWith(`${path}/`) &&
    !key.slice(path.length + 1).includes("/") && data.tenantId === tenantId).slice(0, limit);
  return { size: docs.length, docs: docs.map(([key]) => snap(key)) };
}
function ref(path: string) {
  return { path, id: path.split("/").pop()!, collection: (name: string) => collection(`${path}/${name}`) };
}
function transaction() {
  return {
    get: async (target: { path: string; tenantId?: string; limit?: number }) =>
      target.tenantId ? query(target.path, target.tenantId, target.limit!) : snap(target.path),
    create: (target: { path: string }, value: Data) => { if (records.has(target.path)) throw new Error("Already exists"); records.set(target.path, value); },
    update: (target: { path: string }, value: Data) => records.set(target.path, { ...records.get(target.path), ...value }),
    delete: (target: { path: string }) => records.delete(target.path),
  };
}
const context = { uid: "owner-a", tenantId: "tenant-a", tenantName: "Example", role: "owner" as const, email: null, name: null };
const base = "enaible_tenants/tenant-a";
const draft = { name: "Invoice helper", description: "A draft", instructions: "Help review invoices." };
beforeEach(() => {
  records.clear(); sequence = 0; vi.clearAllMocks();
  records.set(base, { tenantId: "tenant-a", status: "active" });
  records.set(`${base}/members/owner-a`, { tenantId: "tenant-a", userId: "owner-a", role: "owner" });
  mocks.collection.mockImplementation(collection);
  mocks.transaction.mockImplementation((fn) => fn(transaction()));
});

describe("agent drafts", () => {
  it("strictly validates input and rejects tenant IDs or invalid instructions", () => {
    expect(agentDraftActionSchema.safeParse({ action: "create", tenantId: "tenant-b", draft }).success).toBe(false);
    expect(agentDraftActionSchema.safeParse({ action: "create", draft: { ...draft, instructions: "  " } }).success).toBe(false);
    expect(agentDraftActionSchema.safeParse({ action: "create", draft: { ...draft, instructions: "x".repeat(6001) } }).success).toBe(false);
  });
  it("creates, lists, updates and deletes a tenant-owned draft with metadata-only audit", async () => {
    await changeAgentDraft(context, { action: "create", draft });
    const [saved] = await listAgentDrafts(context);
    expect(saved).toMatchObject({ ...draft, revision: 1 });
    expect(records.get(`${base}/agent_drafts/${saved.id}`)).toMatchObject({ tenantId: "tenant-a", createdBy: "owner-a" });
    const audits = [...records.entries()].filter(([key]) => key.startsWith(`${base}/agent_draft_audit/`));
    expect(audits[0][1]).toMatchObject({ tenantId: "tenant-a", agentId: saved.id, action: "create" });
    expect(audits[0][1]).not.toHaveProperty("instructions");
    await changeAgentDraft(context, { action: "update", id: saved.id, revision: 1, draft: { ...draft, name: "Updated" } });
    expect((await listAgentDrafts(context))[0]).toMatchObject({ name: "Updated", revision: 2 });
    await expect(changeAgentDraft(context, { action: "delete", id: saved.id, revision: 1 })).rejects.toMatchObject({ statusCode: 409 });
    await changeAgentDraft(context, { action: "delete", id: saved.id, revision: 2 });
    expect(await listAgentDrafts(context)).toEqual([]);
  });
  it("denies revoked managers, foreign tenant documents and archived organisations", async () => {
    await changeAgentDraft(context, { action: "create", draft });
    const [saved] = await listAgentDrafts(context);
    records.set(`${base}/members/owner-a`, { tenantId: "tenant-a", userId: "owner-a", role: "operator" });
    await expect(changeAgentDraft(context, { action: "delete", id: saved.id, revision: 1 })).rejects.toMatchObject({ statusCode: 403 });
    records.set(`${base}/members/owner-a`, { tenantId: "tenant-a", userId: "owner-a", role: "owner" });
    records.set(`${base}/agent_drafts/${saved.id}`, { ...records.get(`${base}/agent_drafts/${saved.id}`), tenantId: "tenant-b" });
    await expect(changeAgentDraft(context, { action: "delete", id: saved.id, revision: 1 })).rejects.toMatchObject({ statusCode: 404 });
    expect(await listAgentDrafts(context)).toEqual([]);
    records.set(base, { tenantId: "tenant-a", status: "archived" });
    await expect(changeAgentDraft(context, { action: "create", draft })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("limits each tenant to 50 drafts", async () => {
    for (let i = 0; i < 50; i++) await changeAgentDraft(context, { action: "create", draft });
    await expect(changeAgentDraft(context, { action: "create", draft })).rejects.toMatchObject({ statusCode: 409 });
  });
});
