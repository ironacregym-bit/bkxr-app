import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ collection: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  adminDb: { collection: mocks.collection, runTransaction: mocks.transaction },
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
}));
import { acceptInvitation, changeMembership, createInvitation, inviteSchema, membershipActionSchema } from "./membership";

type Data = Record<string, unknown>;
const records = new Map<string, Data>();
let sequence = 0;
const snap = (path: string) => ({
  exists: records.has(path),
  data: () => records.get(path),
  get: (name: string) => records.get(path)?.[name],
});
function collection(path: string) {
  return {
    path,
    doc: (id = `auto-${++sequence}`) => ref(`${path}/${id}`),
    where: (_field: string, _operator: string, tenantId: string) => ({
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
  return { size: docs.length, docs: docs.map(([key, data]) => ({ id: key.split("/").pop(), data: () => data })) };
}
function ref(path: string) {
  return {
    path, id: path.split("/").pop(),
    get: async () => snap(path),
    collection: (name: string) => collection(`${path}/${name}`),
  };
}
function tx() {
  return {
    get: async (target: { path: string; tenantId?: string; limit?: number }) =>
      target.tenantId ? query(target.path, target.tenantId, target.limit || 100) : snap(target.path),
    create: (target: { path: string }, value: Data) => { if (records.has(target.path)) throw new Error("already exists"); records.set(target.path, value); },
    set: (target: { path: string }, value: Data) => records.set(target.path, value),
    update: (target: { path: string }, value: Data) => records.set(target.path, { ...records.get(target.path), ...value }),
    delete: (target: { path: string }) => records.delete(target.path),
  };
}
const context = { uid: "owner-a", tenantId: "tenant-a", tenantName: "Example", role: "owner" as const, email: null, name: null };
const base = "enaible_tenants/tenant-a";
beforeEach(() => {
  records.clear(); sequence = 0; vi.clearAllMocks();
  records.set(base, { tenantId: "tenant-a", status: "active", createdBy: "owner-a" });
  records.set(`${base}/members/owner-a`, { tenantId: "tenant-a", userId: "owner-a", role: "owner" });
  mocks.collection.mockImplementation(collection);
  mocks.transaction.mockImplementation((fn) => fn(tx()));
});

describe("organisation membership", () => {
  it("only permits assignable roles and rejects browser tenant IDs", () => {
    expect(inviteSchema.safeParse({ email: "Alice@Example.com", role: "owner" }).success).toBe(false);
    expect(membershipActionSchema.safeParse({ action: "invite", tenantId: "other", invitation: { email: "a@example.com", role: "administrator" } }).success).toBe(false);
    expect(inviteSchema.parse({ email: " Alice@Example.com ", role: "read_only" }).email).toBe("alice@example.com");
  });
  it("binds a one-time invitation to the intended verified email and tenant", async () => {
    const token = await createInvitation(context, { email: "member@example.com", role: "read_only" });
    expect(token).toHaveLength(43);
    expect([...records.values()].some((record) => Object.values(record).includes(token))).toBe(false);
    await expect(acceptInvitation(token, { uid: "user-b", email: "other@example.com" })).rejects.toMatchObject({ statusCode: 403 });
    await acceptInvitation(token, { uid: "user-b", email: "member@example.com" });
    expect(records.get(`${base}/members/user-b`)).toMatchObject({ tenantId: "tenant-a", userId: "user-b", role: "read_only" });
    await expect(acceptInvitation(token, { uid: "user-c", email: "member@example.com" })).rejects.toMatchObject({ statusCode: 404 });
  });
  it("rejects expired links, archived tenants and revoked inviters", async () => {
    const token = await createInvitation(context, { email: "member@example.com", role: "operator" });
    const invitationKey = [...records.keys()].find((key) => key.startsWith(`${base}/enaible_member_invitations/`))!;
    const invitation = records.get(invitationKey)!;
    records.set(invitationKey, { ...invitation, expiresAt: "2020-01-01T00:00:00.000Z" });
    await expect(acceptInvitation(token, { uid: "user-b", email: "member@example.com" })).rejects.toMatchObject({ statusCode: 403 });
    records.set(invitationKey, invitation);
    records.set(base, { tenantId: "tenant-a", status: "archived", createdBy: "owner-a" });
    await expect(acceptInvitation(token, { uid: "user-b", email: "member@example.com" })).rejects.toMatchObject({ statusCode: 403 });
    records.set(base, { tenantId: "tenant-a", status: "active", createdBy: "owner-a" });
    records.delete(`${base}/members/owner-a`);
    await expect(acceptInvitation(token, { uid: "user-b", email: "member@example.com" })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("prevents changing the owner or own membership and rechecks manager role", async () => {
    records.set(`${base}/members/admin-a`, { tenantId: "tenant-a", userId: "admin-a", role: "administrator" });
    const admin = { ...context, uid: "admin-a", role: "administrator" as const };
    await expect(changeMembership(admin, { action: "remove", userId: "owner-a" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(changeMembership(admin, { action: "role", userId: "admin-a", role: "read_only" })).rejects.toMatchObject({ statusCode: 403 });
    records.set(`${base}/members/admin-a`, { tenantId: "tenant-a", userId: "admin-a", role: "operator" });
    await expect(createInvitation(admin, { email: "member@example.com", role: "operator" })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("revokes invitation links and permits authorised role changes", async () => {
    const token = await createInvitation(context, { email: "member@example.com", role: "operator" });
    const inviteKey = [...records.keys()].find((key) => key.startsWith(`${base}/enaible_member_invitations/`))!;
    await changeMembership(context, { action: "revoke", invitationId: inviteKey.split("/").pop()! });
    await expect(acceptInvitation(token, { uid: "user-b", email: "member@example.com" })).rejects.toMatchObject({ statusCode: 404 });
    records.set(`${base}/members/user-b`, { tenantId: "tenant-a", userId: "user-b", role: "operator" });
    await changeMembership(context, { action: "role", userId: "user-b", role: "approver" });
    expect(records.get(`${base}/members/user-b`)?.role).toBe("approver");
    await changeMembership(context, { action: "remove", userId: "user-b" });
    expect(records.has(`${base}/members/user-b`)).toBe(false);
  });
  it("checks the approved member snapshot inside the membership transaction", async () => {
    records.set(`${base}/members/user-b`, { tenantId: "tenant-a", userId: "user-b", email: "member@example.test", role: "administrator" });
    await expect(changeMembership(context, { action: "remove", userId: "user-b" }, {
      email: "member@example.test", role: "operator",
    })).rejects.toMatchObject({ statusCode: 409 });
    expect(records.has(`${base}/members/user-b`)).toBe(true);
  });
  it("does not revoke an invitation index belonging to another tenant", async () => {
    await createInvitation(context, { email: "member@example.com", role: "operator" });
    const inviteKey = [...records.keys()].find((key) => key.startsWith(`${base}/enaible_member_invitations/`))!;
    const invitationId = inviteKey.split("/").pop()!;
    const indexKey = `enaible_invitation_index/${invitationId}`;
    records.set(indexKey, { tenantId: "tenant-b" });
    await expect(changeMembership(context, { action: "revoke", invitationId })).rejects.toThrow("Invalid invitation index.");
    expect(records.has(inviteKey)).toBe(true);
    expect(records.get(indexKey)).toEqual({ tenantId: "tenant-b" });
  });
});
