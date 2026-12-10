import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";
const mocks = vi.hoisted(() => ({ context: vi.fn(), checkout: vi.fn(), state: vi.fn(), portal: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw { statusCode: 403, message: "Forbidden" }; },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number; message?: string }) => res.status(error.statusCode || 500).json({ error: error.message }),
}));
vi.mock("@/lib/agent-subscription", () => ({
  getAgentSubscription: mocks.state, startAgentCheckout: mocks.checkout, createBillingPortal: mocks.portal,
}));
import handler from "../pages/api/agents/subscription";

function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ENAIBLE_URL", "https://example.test");
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", uid: "user-a", role: "owner" });
});
afterEach(() => vi.unstubAllEnvs());
describe("agent subscription API", () => {
  it("uses the authenticated tenant and rejects browser supplied tenant IDs", async () => {
    const headers = { origin: "https://example.test", "content-type": "application/json", "x-expected-organization": "tenant-a" };
    const res = response();
    await handler({ method: "POST", query: {}, headers, body: { agentId: "workout-builder", action: "checkout", tenantId: "tenant-b" } } as Partial<NextApiRequest> as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.checkout).not.toHaveBeenCalled();
    mocks.checkout.mockResolvedValue("https://checkout.stripe.com/test");
    const valid = response();
    await handler({ method: "POST", query: {}, headers, body: { agentId: "workout-builder", action: "checkout" } } as Partial<NextApiRequest> as NextApiRequest, valid);
    expect(mocks.checkout).toHaveBeenCalledWith("tenant-a", "workout-builder", "user-a");
    expect(valid.status).toHaveBeenCalledWith(200);
  });
  it("rejects cross-origin billing and a stale organisation selection", async () => {
    const body = { agentId: "workout-builder", action: "checkout" };
    const foreign = response();
    await handler({ method: "POST", query: {}, headers: { origin: "https://other.test", "content-type": "application/json", "x-expected-organization": "tenant-a" }, body } as Partial<NextApiRequest> as NextApiRequest, foreign);
    expect(foreign.status).toHaveBeenCalledWith(403);
    const stale = response();
    await handler({ method: "POST", query: {}, headers: { origin: "https://example.test", "content-type": "application/json", "x-expected-organization": "tenant-b" }, body } as Partial<NextApiRequest> as NextApiRequest, stale);
    expect(stale.status).toHaveBeenCalledWith(409);
    expect(mocks.checkout).not.toHaveBeenCalled();
  });
  it("allows only owners to manage billing", async () => {
    mocks.context.mockResolvedValue({ tenantId: "tenant-a", role: "administrator" });
    const res = response();
    await handler({ method: "POST", headers: { "content-type": "application/json" }, body: { agentId: "workout-builder", action: "checkout" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.checkout).not.toHaveBeenCalled();
  });
});
