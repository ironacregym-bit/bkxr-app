import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  records: new Map<string, Record<string, unknown>>(),
  writes: [] as string[],
}));
vi.mock("./server-auth", () => {
  const ref = (path: string): any => ({
    path,
    collection: (name: string) => ({ doc: (id = "audit") => ref(`${path}/${name}/${id}`) }),
    get: async () => snapshot(path),
  });
  const snapshot = (path: string) => {
    const data = fake.records.get(path);
    return { exists: Boolean(data), data: () => data, get: (field: string) => data?.[field] };
  };
  return {
    ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
    adminDb: {
      collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
      runTransaction: async (run: (tx: unknown) => Promise<void>) => run({
        get: async (target: { path: string }) => snapshot(target.path),
        set: (target: { path: string }, value: Record<string, unknown>) => { fake.records.set(target.path, value); fake.writes.push(target.path); },
        create: (target: { path: string }, value: Record<string, unknown>) => { fake.records.set(target.path, value); fake.writes.push(target.path); },
      }),
    },
  };
});

import { hasAgentGrant, isPlatformAdministrator, setAgentGrant } from "./agent-grants";
import type { TenantContext } from "./server-auth";

const context: TenantContext = { uid: "admin-a", tenantId: "tenant-a", tenantName: "Example", role: "owner", name: null, email: null };
const tenant = "enaible_tenants/tenant-a";
const grant = `${tenant}/enaible_agent_grants/workout-builder`;

beforeEach(() => {
  fake.records.clear(); fake.writes.length = 0;
  fake.records.set(tenant, { tenantId: "tenant-a", status: "active" });
  fake.records.set(`${tenant}/members/admin-a`, { tenantId: "tenant-a", userId: "admin-a", role: "owner" });
  vi.stubEnv("ENAIBLE_PLATFORM_ADMIN_UIDS", "admin-a, admin-b");
});
afterEach(() => vi.unstubAllEnvs());

describe("platform agent grants", () => {
  it("only recognises exact server-configured user IDs", () => {
    expect(isPlatformAdministrator("admin-a")).toBe(true);
    expect(isPlatformAdministrator("admin")).toBe(false);
    expect(isPlatformAdministrator("")).toBe(false);
  });

  it("grants and revokes access for the selected tenant with an audit event", async () => {
    expect(await hasAgentGrant("tenant-a", "workout-builder")).toBe(false);
    await setAgentGrant(context, "workout-builder", true);
    expect(await hasAgentGrant("tenant-a", "workout-builder")).toBe(true);
    expect(await hasAgentGrant("tenant-b", "workout-builder")).toBe(false);
    expect(fake.records.get(grant)).toMatchObject({ tenantId: "tenant-a", agentId: "workout-builder", updatedBy: "admin-a" });
    expect(fake.writes).toHaveLength(2);
    await setAgentGrant(context, "workout-builder", true);
    expect(fake.writes).toHaveLength(2);
    await setAgentGrant(context, "workout-builder", false);
    expect(await hasAgentGrant("tenant-a", "workout-builder")).toBe(false);
    expect(fake.writes).toHaveLength(4);
  });

  it("rejects unconfigured users, removed membership, and invalid stored tenant data", async () => {
    await expect(setAgentGrant({ ...context, uid: "customer" }, "workout-builder", true)).rejects.toMatchObject({ statusCode: 403 });
    fake.records.set(`${tenant}/members/admin-a`, { tenantId: "tenant-a", userId: "admin-a", role: "operator" });
    await expect(setAgentGrant(context, "workout-builder", true)).rejects.toMatchObject({ statusCode: 403 });
    expect(fake.writes).toHaveLength(0);
    fake.records.set(grant, { tenantId: "tenant-b", agentId: "workout-builder", active: true, updatedAt: new Date().toISOString(), updatedBy: "admin-a" });
    await expect(hasAgentGrant("tenant-a", "workout-builder")).rejects.toThrow("Invalid agent grant");
  });
});
