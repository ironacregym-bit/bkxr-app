// Verify that MCP credentials cannot approve a human-only proposal endpoint.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({ context: vi.fn(), approve: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw { statusCode: 403 }; },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number }) => res.status(error.statusCode || 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/mcp-proposals", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./mcp-proposals")>();
  return { ...actual, approveProposal: mocks.approve, readProposal: mocks.read };
});
import approval from "../pages/api/mcp/proposals/[id]";

const request = (origin = "https://example.test", body: unknown = { approve: true }) => ({
  method: "POST", query: { id: "a".repeat(64) }, headers: { origin, authorization: "Bearer token", "content-type": "application/json" }, body,
}) as Partial<NextApiRequest> as NextApiRequest;
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENAIBLE_URL", "https://example.test");
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", uid: "u", role: "owner" });
});
afterEach(() => vi.unstubAllEnvs());

it("requires a real browser session, same-origin request and explicit approval", async () => {
  mocks.context.mockRejectedValueOnce({ statusCode: 401 });
  const unauthorized = response();
  await approval(request(), unauthorized);
  expect(unauthorized.status).toHaveBeenCalledWith(401);
  const foreign = response();
  await approval(request("https://evil.test"), foreign);
  expect(foreign.status).toHaveBeenCalledWith(403);
  const unconfirmed = response();
  await approval(request("https://example.test", { approve: false }), unconfirmed);
  expect(unconfirmed.status).toHaveBeenCalledWith(400);
  expect(mocks.approve).not.toHaveBeenCalled();
  const accepted = response();
  await approval(request(), accepted);
  expect(mocks.approve).toHaveBeenCalledTimes(1);
  expect(accepted.status).toHaveBeenCalledWith(200);
});
