import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";
const mocks = vi.hoisted(() => ({ context: vi.fn(), user: vi.fn(), create: vi.fn(), change: vi.fn(), accept: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context, requireVerifiedGoogleUser: mocks.user,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw { statusCode: 403 }; },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number }) => res.status(error.statusCode || 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/membership", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./membership")>();
  return { ...actual, createInvitation: mocks.create, changeMembership: mocks.change, acceptInvitation: mocks.accept, listMemberships: mocks.list };
});
import members from "../pages/api/organizations/members";
import accept from "../pages/api/organizations/accept-invitation";

const request = (body: unknown, origin = "https://example.test") => ({
  method: "POST", query: {}, headers: { "content-type": "application/json", origin }, body,
}) as NextApiRequest;
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENAIBLE_URL", "https://example.test");
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", uid: "u", role: "owner" });
  mocks.user.mockResolvedValue({ uid: "u", email: "u@example.com" });
});
afterEach(() => vi.unstubAllEnvs());

describe("membership APIs", () => {
  it("denies non-managers, cross-origin requests and caller-supplied tenant IDs", async () => {
    mocks.context.mockResolvedValueOnce({ role: "operator" });
    const denied = response();
    await members(request({ action: "invite", invitation: { email: "a@example.com", role: "read_only" } }), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    const foreign = response();
    await members(request({ action: "remove", userId: "u2" }, "https://evil.test"), foreign);
    expect(foreign.status).toHaveBeenCalledWith(403);
    const spoofed = response();
    await members(request({ action: "invite", tenantId: "tenant-b", invitation: { email: "a@example.com", role: "owner" } }), spoofed);
    expect(spoofed.status).toHaveBeenCalledWith(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.change).not.toHaveBeenCalled();
  });
  it("requires freshly verified identity and a strict one-time token", async () => {
    mocks.user.mockRejectedValueOnce({ statusCode: 401 });
    const unauthorized = response();
    await accept(request({ token: "A".repeat(43) }), unauthorized);
    expect(unauthorized.status).toHaveBeenCalledWith(401);
    const invalid = response();
    await accept(request({ token: "A".repeat(43), tenantId: "tenant-b" }), invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    const valid = response();
    await accept(request({ token: "A".repeat(43) }), valid);
    expect(mocks.accept).toHaveBeenCalledWith("A".repeat(43), { uid: "u", email: "u@example.com" });
    expect(valid.status).toHaveBeenCalledWith(200);
  });
});
