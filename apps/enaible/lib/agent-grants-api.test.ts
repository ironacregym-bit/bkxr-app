import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  context: vi.fn(), isAdmin: vi.fn(), get: vi.fn(), set: vi.fn(),
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
}));
vi.mock("@/lib/server-auth", () => ({
  ApiError: fake.ApiError,
  requireTenantContext: fake.context,
  sendApiError: (res: any, error: unknown) => res.status(error instanceof fake.ApiError ? error.statusCode : 500).json({ error: "failed" }),
}));
vi.mock("@/lib/agent-grants", () => ({ isPlatformAdministrator: fake.isAdmin, hasAgentGrant: fake.get, setAgentGrant: fake.set }));
import handler from "../pages/api/agents/grant";

const response = () => {
  const res: any = { statusCode: 0 };
  res.setHeader = vi.fn();
  res.status = vi.fn((status: number) => { res.statusCode = status; return res; });
  res.json = vi.fn(() => res);
  return res;
};

beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENAIBLE_URL", "https://example.test");
  fake.context.mockResolvedValue({ uid: "admin", tenantId: "tenant-a", role: "owner" });
  fake.isAdmin.mockReturnValue(true);
});
afterEach(() => vi.unstubAllEnvs());

it("rejects customers, cross-origin requests, and browser-supplied tenant IDs", async () => {
  const req: any = { method: "POST", query: {}, headers: { origin: "https://example.test", "content-type": "application/json", "x-expected-organization": "tenant-a" }, body: { agentId: "workout-builder", active: true } };
  fake.isAdmin.mockReturnValueOnce(false);
  const denied = response(); await handler(req, denied); expect(denied.statusCode).toBe(403);
  const foreign = response(); await handler({ ...req, headers: { ...req.headers, origin: "https://other.test" } }, foreign); expect(foreign.statusCode).toBe(403);
  const tenant = response(); await handler({ ...req, body: { ...req.body, tenantId: "tenant-b" } }, tenant); expect(tenant.statusCode).toBe(400);
  const stale = response(); await handler({ ...req, headers: { ...req.headers, "x-expected-organization": "tenant-b" } }, stale); expect(stale.statusCode).toBe(409);
  expect(fake.set).not.toHaveBeenCalled();
  const accepted = response(); await handler(req, accepted); expect(accepted.statusCode).toBe(200);
  expect(fake.set).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a" }), "workout-builder", true);
});
