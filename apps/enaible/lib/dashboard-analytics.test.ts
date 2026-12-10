import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  subscription: vi.fn(), invoice: vi.fn(), settings: undefined as Record<string, unknown> | undefined,
  queries: [] as Array<[string, string, unknown]>, docs: [] as Array<{ id: string; data: () => unknown }>,
  sizeOverride: undefined as number | undefined,
  memberRole: "owner", tenantStatus: "active", saved: undefined as Record<string, unknown> | undefined,
}));
vi.mock("./agent-subscription", () => ({ getAgentSubscription: fake.subscription }));
vi.mock("./invoice-setup", () => ({ getInvoiceSetup: fake.invoice }));
vi.mock("./server-auth", () => {
  const tenantRef = {
    kind: "tenant",
    collection: (name: string) => {
      if (name === "enaible_agent_executions") {
        const query = {
          where: (field: string, operation: string, value: unknown) => { fake.queries.push([field, operation, value]); return query; },
          orderBy: () => query,
          limit: () => query,
          get: async () => ({ size: fake.sizeOverride ?? fake.docs.length, docs: fake.docs }),
        };
        return query;
      }
      return { doc: () => name === "members" ? { kind: "member" } : {
        kind: "settings", get: async () => ({ exists: Boolean(fake.settings), data: () => fake.settings }),
      } };
    },
  };
  return {
    ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
    adminDb: {
      collection: () => ({ doc: () => tenantRef }),
      runTransaction: async (run: (tx: unknown) => Promise<void>) => run({
        get: async (ref: { kind: string }) => ref.kind === "tenant"
          ? { exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : fake.tenantStatus }
          : { exists: true, get: (field: string) => ({ tenantId: "tenant-a", userId: "user-a", role: fake.memberRole }[field]) },
        set: (_ref: unknown, value: Record<string, unknown>) => { fake.saved = value; },
      }),
    },
  };
});

import { getDashboardMetrics, saveDashboardSettings, summariseExecutions } from "./dashboard-analytics";
import type { TenantContext } from "./server-auth";

const context: TenantContext = { uid: "user-a", tenantId: "tenant-a", tenantName: "Example", role: "owner", name: null, email: null };
const settings = { minutesSavedPerRun: 15, hourlyCostMinor: 2400, currency: "GBP" as const };
const now = new Date("2026-12-10T12:00:00.000Z");
function run(id: string, status: string, startedAt = "2026-12-10T09:00:00.000Z", tenantId = "tenant-a") {
  return { id, data: { tenantId, agentId: "workout-builder", executionId: id, startedAt, status } };
}
beforeEach(() => {
  vi.clearAllMocks(); fake.settings = undefined; fake.queries = []; fake.docs = []; fake.saved = undefined; fake.sizeOverride = undefined;
  fake.memberRole = "owner"; fake.tenantStatus = "active";
  fake.subscription.mockResolvedValue({ canWrite: true }); fake.invoice.mockResolvedValue({ subscribed: false });
  vi.stubEnv("ENAIBLE_FREE_TEST_TENANT_ID", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("dashboard analytics", () => {
  it("counts actual outcomes and estimates savings only for successful runs", () => {
    const result = summariseExecutions("tenant-a", 7, now, [run("a", "succeeded"), run("b", "succeeded"), run("c", "failed"), run("d", "running")], ["workout-builder"], settings, true);
    expect(result).toMatchObject({ runs: 4, succeeded: 2, failed: 1, running: 1, savings: { minutes: 30, amountMinor: 1200, currency: "GBP" } });
    expect(result.successRate).toBeCloseTo(2 / 3);
    expect(result.series.at(-1)).toMatchObject({ date: "2026-12-10", runs: 4, succeeded: 2, failed: 1 });
    expect(result.series).toHaveLength(7);
  });
  it("does not invent savings or a success rate, and hides financial settings from non-managers", () => {
    expect(summariseExecutions("tenant-a", 7, now, [], [], null, true)).toMatchObject({ savings: null, successRate: null, runs: 0 });
    const result = summariseExecutions("tenant-a", 7, now, [run("a", "succeeded")], ["workout-builder"], settings, false);
    expect(result).toMatchObject({ savings: { minutes: 15, amountMinor: null, currency: null }, settings: null });
  });
  it("rejects foreign tenants, ungranted agents and invalid dates rather than counting them", () => {
    expect(() => summariseExecutions("tenant-a", 7, now, [run("a", "succeeded", undefined, "tenant-b")], ["workout-builder"], settings, true)).toThrow();
    expect(() => summariseExecutions("tenant-a", 7, now, [run("a", "succeeded")], [], settings, true)).toThrow();
    expect(() => summariseExecutions("tenant-a", 7, now, [run("a", "succeeded", "2026-12-01T00:00:00.000Z")], ["workout-builder"], settings, true)).toThrow();
    expect(() => summariseExecutions("tenant-a", 7, now, [run("a", "unknown")], ["workout-builder"], settings, true)).toThrow();
  });
  it("queries only the server-derived tenant and entitled agent over a bounded period", async () => {
    fake.docs = [{ id: "a", data: () => run("a", "succeeded").data }];
    const result = await getDashboardMetrics(context, 7, now);
    expect(result.runs).toBe(1);
    expect(fake.queries).toEqual([
      ["tenantId", "==", "tenant-a"], ["agentId", "==", "workout-builder"],
      ["startedAt", ">=", "2026-12-04T00:00:00.000Z"], ["startedAt", "<=", now.toISOString()],
    ]);
    fake.subscription.mockResolvedValue({ canWrite: false }); fake.queries = []; fake.docs = [];
    expect((await getDashboardMetrics(context, 7, now)).runs).toBe(0);
    expect(fake.queries).toEqual([]);
  });
  it("rechecks active manager membership before saving tenant settings", async () => {
    await saveDashboardSettings(context, settings);
    expect(fake.saved).toMatchObject({ ...settings, tenantId: "tenant-a", updatedBy: "user-a" });
    fake.saved = undefined; fake.memberRole = "operator";
    await expect(saveDashboardSettings(context, settings)).rejects.toMatchObject({ statusCode: 403 });
    expect(fake.saved).toBeUndefined();
    fake.memberRole = "owner"; fake.tenantStatus = "archived";
    await expect(saveDashboardSettings(context, settings)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("only includes the subscribed invoice pilot for an authorised manager", async () => {
    vi.stubEnv("ENAIBLE_FREE_TEST_TENANT_ID", "tenant-a");
    fake.subscription.mockResolvedValue({ canWrite: false });
    fake.invoice.mockResolvedValue({ subscribed: true });
    await getDashboardMetrics(context, 7, now);
    expect(fake.queries).toContainEqual(["agentId", "==", "invoice-processor"]);
    fake.queries = [];
    await getDashboardMetrics({ ...context, role: "operator" }, 7, now);
    expect(fake.queries).toEqual([]);
    vi.stubEnv("ENAIBLE_FREE_TEST_TENANT_ID", "tenant-b");
    await getDashboardMetrics(context, 7, now);
    expect(fake.queries).toEqual([]);
  });
  it("rejects oversized periods instead of showing partial totals", async () => {
    fake.sizeOverride = 5001;
    await expect(getDashboardMetrics(context, 90, now)).rejects.toMatchObject({ statusCode: 409 });
  });
});
