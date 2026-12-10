import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({ context: vi.fn(), role: vi.fn(), transaction: vi.fn(), pilot: vi.fn(), list: vi.fn(), setup: vi.fn() }));
vi.mock("@/lib/invoice-setup", () => ({ getInvoiceSetup: mocks.setup }));
vi.mock("@/lib/server-auth", () => ({
  adminDb: {
    runTransaction: mocks.transaction,
    collection: () => ({ doc: () => ({ collection: () => ({ doc: () => ({ kind: "counter" }) }) }) }),
  },
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context,
  requireRole: mocks.role,
  sendApiError: (res: NextApiResponse, error: { statusCode?: number; message?: string }) => res.status(error.statusCode || 500).json({ error: error.message }),
}));
vi.mock("@/lib/invoice-store", () => ({
  INVOICE_AGENT_ID: "invoice-processor",
  invoiceRefs: () => ({
    invoices: { doc: (id = "new-id") => ({ kind: "invoice", id }) },
    references: { doc: () => ({ kind: "reference" }) },
    events: { doc: () => ({ kind: "event" }) },
  }),
  referenceKey: () => "reference-hash",
  requireInvoicePilot: mocks.pilot,
  listInvoices: mocks.list,
}));
import handler from "../pages/api/invoice-agent/invoices";

const invoice = { driver: "Pat", reference: "001", date: "2026-01-01", amountMinor: 1200, currency: "GBP", details: "" };
const req = (method: string, body?: unknown) => ({ method, body, query: {}, headers: { "content-type": "application/json" } }) as NextApiRequest;
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", uid: "user-a", role: "owner" });
  mocks.setup.mockResolvedValue({ subscribed: true });
});

describe("invoice API security", () => {
  it("denies writes without an invoice subscription", async () => {
    mocks.setup.mockResolvedValueOnce({ subscribed: false });
    const res = response(); await handler(req("POST", { invoice }), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("denies unauthenticated callers and roles other than owner/admin", async () => {
    mocks.context.mockRejectedValueOnce({ statusCode: 401 });
    const unauthenticated = response();
    await handler(req("GET"), unauthenticated);
    expect(unauthenticated.status).toHaveBeenCalledWith(401);
    mocks.role.mockImplementationOnce((_context, allowed: string[]) => { expect(allowed).toEqual(["owner", "administrator"]); throw { statusCode: 403 }; });
    const denied = response();
    await handler(req("GET"), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("rejects tenant IDs in request data and blocks non-pilot writes", async () => {
    const invalid = response();
    await handler(req("POST", { tenantId: "tenant-b", invoice }), invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    mocks.pilot.mockImplementationOnce(() => { throw { statusCode: 403 }; });
    const denied = response();
    await handler(req("POST", { invoice }), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("creates tenant-scoped drafts and an audit entry in one transaction", async () => {
    const tx = {
      get: vi.fn(async (ref) => ref.kind === "reference" ? { exists: false } : { exists: false, get: () => 0 }),
      create: vi.fn(), set: vi.fn(),
    };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response();
    await handler(req("POST", { invoice }), res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(tx.create).toHaveBeenCalledWith(expect.objectContaining({ kind: "invoice" }), expect.objectContaining({ ...invoice, tenantId: "tenant-a", agentId: "invoice-processor", status: "draft", createdBy: "user-a" }));
    expect(tx.create).toHaveBeenCalledWith(expect.objectContaining({ kind: "event" }), expect.objectContaining({ tenantId: "tenant-a", action: "created", actorId: "user-a" }));
    expect(tx.create.mock.calls.find(([ref]) => ref.kind === "event")![1]).not.toHaveProperty("driver");
  });
  it("rejects duplicate references without writes", async () => {
    const tx = { get: vi.fn(async (ref) => ({ exists: ref.kind === "reference", get: () => 0 })), create: vi.fn(), set: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response();
    await handler(req("POST", { invoice }), res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(tx.create).not.toHaveBeenCalled();
  });
  it.each([
    [{ ...invoice, tenantId: "tenant-b", agentId: "invoice-processor", status: "draft", revision: 1 }, 404],
    [{ ...invoice, tenantId: "tenant-a", agentId: "invoice-processor", status: "approved", revision: 1 }, 409],
  ])("rejects foreign or previously approved invoices", async (data, status) => {
    const tx = { get: vi.fn().mockResolvedValue({ exists: true, data: () => data }), update: vi.fn(), create: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response();
    await handler(req("PUT", { id: "invoice-1", revision: 1 }), res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(tx.update).not.toHaveBeenCalled();
  });
  it("approves a verified draft exactly once", async () => {
    const tx = { get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ ...invoice, tenantId: "tenant-a", agentId: "invoice-processor", status: "draft", revision: 1 }) }), update: vi.fn(), create: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response();
    await handler(req("PUT", { id: "invoice-1", revision: 1 }), res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(tx.update).toHaveBeenCalledWith(expect.objectContaining({ id: "invoice-1" }), expect.objectContaining({ status: "approved", approvedBy: "user-a" }));
  });
  it("rejects approval of a draft that changed since it was reviewed", async () => {
    const tx = { get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ ...invoice, tenantId: "tenant-a", agentId: "invoice-processor", status: "draft", revision: 2 }) }), update: vi.fn(), create: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response();
    await handler(req("PUT", { id: "invoice-1", revision: 1 }), res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(tx.update).not.toHaveBeenCalled();
  });
  it("allows authorised deletion even when pilot writes are unavailable", async () => {
    const tx = {
      get: vi.fn(async (ref) => {
        if (ref.kind === "invoice") return { exists: true, data: () => ({ ...invoice, tenantId: "tenant-a", agentId: "invoice-processor", status: "approved" }) };
        if (ref.kind === "reference") return { exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : "invoice-1" };
        return { exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : 1 };
      }),
      delete: vi.fn(), update: vi.fn(), create: vi.fn(),
    };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const res = response();
    await handler(req("DELETE", { id: "invoice-1" }), res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mocks.pilot).not.toHaveBeenCalled();
    expect(tx.delete).toHaveBeenCalledTimes(2);
    expect(tx.create).toHaveBeenCalledWith(expect.objectContaining({ kind: "event" }), expect.objectContaining({ action: "deleted" }));
  });
});
