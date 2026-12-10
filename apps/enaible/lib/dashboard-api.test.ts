import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const fake = vi.hoisted(() => ({
  context: vi.fn(), metrics: vi.fn(), save: vi.fn(),
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
}));
vi.mock("@/lib/server-auth", () => ({
  ApiError: fake.ApiError,
  requireTenantContext: fake.context,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw new fake.ApiError(403, "Forbidden"); },
  sendApiError: (res: NextApiResponse, error: unknown) => res.status(error instanceof fake.ApiError ? error.statusCode : 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/dashboard-analytics", () => ({ getDashboardMetrics: fake.metrics, saveDashboardSettings: fake.save }));
import handler from "../pages/api/dashboard";

function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
function request(input: Partial<NextApiRequest>) {
  return input as NextApiRequest;
}
const context = { uid: "user-a", tenantId: "tenant-a", role: "owner" };
const settings = { minutesSavedPerRun: 15, hourlyCostMinor: 2400, currency: "GBP" };
const headers = { origin: "https://example.test", "content-type": "application/json", "x-expected-organization": "tenant-a" };
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENAIBLE_URL", "https://example.test"); fake.context.mockResolvedValue(context);
  fake.metrics.mockResolvedValue({ runs: 0 });
});
afterEach(() => vi.unstubAllEnvs());

describe("dashboard API", () => {
  it("validates the period and uses the session tenant", async () => {
    const good = response();
    await handler(request({ method: "GET", query: { days: "7" } }), good);
    expect(fake.metrics).toHaveBeenCalledWith(context, 7);
    const invalid = response();
    await handler(request({ method: "GET", query: { days: "7", tenantId: "tenant-b" } }), invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
  });
  it("denies unauthenticated or unauthorised callers", async () => {
    fake.context.mockRejectedValueOnce(new fake.ApiError(401, "Authentication required"));
    const unauthenticated = response(); await handler(request({ method: "GET", query: { days: "7" } }), unauthenticated);
    expect(unauthenticated.status).toHaveBeenCalledWith(401);
    fake.context.mockResolvedValueOnce({ ...context, role: "read_only" });
    const denied = response(); await handler(request({ method: "GET", query: { days: "7" } }), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
  });
  it("requires a manager, same origin, current tenant and valid settings to save", async () => {
    const input = { method: "PUT", query: {}, headers, body: settings };
    fake.context.mockResolvedValueOnce({ ...context, role: "operator" });
    const denied = response(); await handler(request(input), denied); expect(denied.status).toHaveBeenCalledWith(403);
    const foreign = response(); await handler(request({ ...input, headers: { ...headers, origin: "https://other.test" } }), foreign); expect(foreign.status).toHaveBeenCalledWith(403);
    const stale = response(); await handler(request({ ...input, headers: { ...headers, "x-expected-organization": "tenant-b" } }), stale); expect(stale.status).toHaveBeenCalledWith(409);
    const invalid = response(); await handler(request({ ...input, body: { ...settings, tenantId: "tenant-b" } }), invalid); expect(invalid.status).toHaveBeenCalledWith(400);
    const negative = response(); await handler(request({ ...input, body: { ...settings, hourlyCostMinor: -1 } }), negative); expect(negative.status).toHaveBeenCalledWith(400);
    expect(fake.save).not.toHaveBeenCalled();
    const good = response(); await handler(request(input), good); expect(good.status).toHaveBeenCalledWith(200);
    expect(fake.save).toHaveBeenCalledWith(context, settings);
  });
});
