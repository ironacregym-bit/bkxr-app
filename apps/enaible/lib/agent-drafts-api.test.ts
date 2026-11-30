import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";
const mocks = vi.hoisted(() => ({ context: vi.fn(), list: vi.fn(), change: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw { statusCode: 403 }; },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number }) => res.status(error.statusCode || 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/agent-drafts", () => ({ listAgentDrafts: mocks.list, changeAgentDraft: mocks.change }));
import handler from "../pages/api/agent-drafts";

const body = { action: "create", draft: { name: "Agent", description: "", instructions: "Help." } };
function request(overrides: object = {}) {
  const req: Partial<NextApiRequest> = { method: "POST", query: {}, headers: { origin: "https://example.test", "content-type": "application/json", "x-expected-organization": "tenant-a" }, body, ...overrides };
  return req as NextApiRequest;
}
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENAIBLE_URL", "https://example.test");
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", uid: "user-a", role: "owner" });
  mocks.list.mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

describe("agent draft API", () => {
  it("uses the current tenant and denies unauthenticated or unprivileged users", async () => {
    mocks.context.mockRejectedValueOnce({ statusCode: 401 });
    const unauthenticated = response(); await handler(request(), unauthenticated);
    expect(unauthenticated.status).toHaveBeenCalledWith(401);
    mocks.context.mockResolvedValueOnce({ tenantId: "tenant-a", role: "operator" });
    const denied = response(); await handler(request(), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    const get = response(); await handler(request({ method: "GET" }), get);
    expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a" }));
    expect(get.json).toHaveBeenCalledWith({ tenantId: "tenant-a", drafts: [] });
  });
  it("rejects foreign origins, changed organisations and tenant injection", async () => {
    const foreign = response();
    await handler(request({ headers: { origin: "https://evil.test", "content-type": "application/json", "x-expected-organization": "tenant-a" } }), foreign);
    expect(foreign.status).toHaveBeenCalledWith(403);
    const switched = response();
    await handler(request({ headers: { origin: "https://example.test", "content-type": "application/json", "x-expected-organization": "tenant-b" } }), switched);
    expect(switched.status).toHaveBeenCalledWith(409);
    const injected = response();
    await handler(request({ body: { ...body, tenantId: "tenant-b" } }), injected);
    expect(injected.status).toHaveBeenCalledWith(400);
    expect(mocks.change).not.toHaveBeenCalled();
  });
  it("saves validated drafts in the server-derived tenant", async () => {
    const res = response(); await handler(request(), res);
    expect(mocks.change).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", uid: "user-a" }), body);
    expect(res.status).toHaveBeenCalledWith(201);
  });
});
