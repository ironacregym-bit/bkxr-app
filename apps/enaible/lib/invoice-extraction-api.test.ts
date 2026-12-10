import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({ context: vi.fn(), role: vi.fn(), pilot: vi.fn(), transaction: vi.fn(), extract: vi.fn(), batch: vi.fn(), setup: vi.fn() }));
vi.mock("@/lib/invoice-setup", () => ({ getInvoiceSetup: mocks.setup }));
vi.mock("@/lib/server-auth", () => ({
  adminDb: {
    runTransaction: mocks.transaction,
    batch: mocks.batch,
    collection: () => ({ doc: (tenant: string) => ({ collection: () => ({ doc: (id: string) => ({ kind: "usage", tenant, id }) }) }) }),
  },
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context,
  requireRole: mocks.role,
  sendApiError: (res: NextApiResponse, error: { statusCode?: number }) => res.status(error.statusCode || 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/invoice-store", () => ({ INVOICE_AGENT_ID: "invoice-processor", requireInvoicePilot: mocks.pilot }));
vi.mock("@/lib/agent-logging", () => ({
  executionRef: (tenantId: string, id: string) => ({ kind: "execution", tenantId, id }),
  runtimeEventsRef: (tenantId: string) => ({ doc: () => ({ kind: "event", tenantId }) }),
}));
vi.mock("@/lib/invoice-extraction-model", () => ({ extractInvoiceSuggestions: mocks.extract }));
import handler from "../pages/api/invoice-agent/extract";

const req = (body: unknown = { text: "Synthetic invoice", confirmSendToGoogle: true }) =>
  ({ method: "POST", query: {}, headers: { "content-type": "application/json" }, body }) as NextApiRequest;
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GEMINI_API_KEY", "synthetic-test-key");
  vi.stubEnv("ENAIBLE_INVOICE_GEMINI_ENABLED", "true");
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", uid: "user-a", role: "owner" });
  mocks.setup.mockResolvedValue({ subscribed: true });
  mocks.extract.mockResolvedValue({ suggestions: {}, omitted: [] });
  mocks.batch.mockReturnValue({ update: vi.fn(), create: vi.fn(), commit: vi.fn().mockResolvedValue(undefined) });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("invoice extraction API", () => {
  it("does not run without an invoice subscription", async () => {
    mocks.setup.mockResolvedValueOnce({ subscribed: false });
    const denied = response(); await handler(req(), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    expect(mocks.extract).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated, unauthorised and non-pilot callers", async () => {
    mocks.context.mockRejectedValueOnce({ statusCode: 401 });
    const unauthenticated = response(); await handler(req(), unauthenticated);
    expect(unauthenticated.status).toHaveBeenCalledWith(401);
    mocks.role.mockImplementationOnce((_ctx, roles: string[]) => { expect(roles).toEqual(["owner", "administrator"]); throw { statusCode: 403 }; });
    const denied = response(); await handler(req(), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    mocks.pilot.mockImplementationOnce(() => { throw { statusCode: 403 }; });
    const otherTenant = response(); await handler(req(), otherTenant);
    expect(otherTenant.status).toHaveBeenCalledWith(403);
    expect(mocks.extract).not.toHaveBeenCalled();
  });
  it("rejects missing consent, a supplied tenant ID and disabled AI", async () => {
    for (const body of [{ text: "x", confirmSendToGoogle: false }, { text: "x", confirmSendToGoogle: true, tenantId: "tenant-b" }]) {
      const res = response(); await handler(req(body), res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    vi.stubEnv("ENAIBLE_INVOICE_GEMINI_ENABLED", "false");
    const disabled = response(); await handler(req(), disabled);
    expect(disabled.status).toHaveBeenCalledWith(503);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.extract).not.toHaveBeenCalled();
  });
  it("enforces the tenant's transactional daily limit", async () => {
    const tx = { get: vi.fn().mockResolvedValue({ exists: true, get: (field: string) => ({ tenantId: "tenant-a", agentId: "invoice-processor", count: 20 })[field as "count"] }), create: vi.fn(), set: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response(); await handler(req(), res);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(mocks.extract).not.toHaveBeenCalled();
    expect(tx.set).not.toHaveBeenCalled();
  });
  it("counts failed attempts and records only execution metadata, not invoice content", async () => {
    const tx = { get: vi.fn().mockResolvedValue({ exists: false }), create: vi.fn(), set: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    mocks.extract.mockRejectedValueOnce(new Error("provider contained secret invoice"));
    const res = response(); await handler(req(), res);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(tx.set).toHaveBeenCalledWith(expect.objectContaining({ kind: "usage", tenant: "tenant-a" }), expect.objectContaining({ tenantId: "tenant-a", agentId: "invoice-processor", count: 1 }));
    expect(JSON.stringify([...tx.create.mock.calls, ...tx.set.mock.calls, vi.mocked(res.json).mock.calls])).not.toContain("Synthetic invoice");
    const batch = mocks.batch.mock.results[0].value;
    expect(JSON.stringify([...batch.update.mock.calls, ...batch.create.mock.calls])).not.toContain("Synthetic invoice");
    expect(JSON.stringify(vi.mocked(res.json).mock.calls)).not.toContain("secret invoice");
  });
  it("returns suggestions without creating or approving an invoice", async () => {
    const tx = { get: vi.fn().mockResolvedValue({ exists: false }), create: vi.fn(), set: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response(); await handler(req(), res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mocks.extract).toHaveBeenCalledWith("Synthetic invoice");
    expect(tx.create.mock.calls.map(([ref]) => ref.kind).sort()).toEqual(["event", "execution"]);
  });
});
