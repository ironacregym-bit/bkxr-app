import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({ context: vi.fn(), transaction: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  adminDb: {
    collection: () => ({ doc: (id: string) => ({
      kind: "tenant", id,
      collection: (name: string) => ({ doc: (doc: string) => ({
        kind: name === "members" ? "member" : "subscription", id: doc, get: mocks.read,
      }) }),
    }) }),
    runTransaction: mocks.transaction,
  },
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  requireTenantContext: mocks.context,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw { statusCode: 403, message: "Forbidden" }; },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number; message?: string }) => res.status(error.statusCode || 500).json({ error: error.message }),
}));
vi.mock("@/lib/invoice-store", () => ({ INVOICE_AGENT_ID: "invoice-processor" }));

import { getInvoiceSetup, updateInvoiceSetup } from "./invoice-setup";
import handler from "../pages/api/invoice-agent/setup";

const context = { tenantId: "tenant-a", tenantName: "Example", uid: "user-a", role: "owner" as const, email: null, name: null };
const setup = { companyName: "Example", defaultCurrency: "GBP" as const, referenceLabel: "Invoice number" };
const record = { tenantId: "tenant-a", agentId: "invoice-processor", subscribedAt: "2026-01-01T00:00:00.000Z", subscribedBy: "user-a" };

function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}
function request(body: unknown) {
  return { method: "POST", query: {}, headers: { "content-type": "application/json" }, body } as NextApiRequest;
}
function transaction(role = "owner", current: unknown = null) {
  const tx = {
    get: vi.fn(async (ref: { kind: string }) => {
      const data = ref.kind === "tenant" ? { tenantId: "tenant-a", status: "active" } :
        ref.kind === "member" ? { tenantId: "tenant-a", userId: "user-a", role } : current;
      return { exists: !!data, data: () => data, get: (key: string) => (data as Record<string, unknown> | null)?.[key] };
    }),
    create: vi.fn(), update: vi.fn(),
  };
  mocks.transaction.mockImplementation((fn) => fn(tx));
  return tx;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue(context);
});
afterEach(() => vi.unstubAllEnvs());

describe("invoice subscription and setup", () => {
  it("only advertises the invoice pilot to its configured organisation", async () => {
    vi.stubEnv("ENAIBLE_FREE_TEST_TENANT_ID", "tenant-a");
    mocks.read.mockResolvedValue({ exists: false });
    const available = response();
    await handler({ method: "GET", query: {} } as NextApiRequest, available);
    expect(available.json).toHaveBeenCalledWith(expect.objectContaining({ pilotAvailable: true }));
    mocks.context.mockResolvedValue({ ...context, tenantId: "tenant-b" });
    const unavailable = response();
    await handler({ method: "GET", query: {} } as NextApiRequest, unavailable);
    expect(unavailable.json).toHaveBeenCalledWith(expect.objectContaining({ pilotAvailable: false }));
  });
  it("creates an idempotent free subscription for the authenticated tenant", async () => {
    const tx = transaction();
    await updateInvoiceSetup(context, { action: "subscribe" });
    expect(tx.create).toHaveBeenCalledWith(expect.objectContaining({ kind: "subscription" }), expect.objectContaining({ tenantId: "tenant-a", agentId: "invoice-processor", subscribedBy: "user-a" }));
    const existing = transaction("owner", record);
    await updateInvoiceSetup(context, { action: "subscribe" });
    expect(existing.create).not.toHaveBeenCalled();
  });
  it("rechecks membership and requires an existing subscription for setup", async () => {
    const denied = transaction("operator");
    await expect(updateInvoiceSetup(context, { action: "setup", setup })).rejects.toMatchObject({ statusCode: 403 });
    expect(denied.update).not.toHaveBeenCalled();
    const missing = transaction();
    await expect(updateInvoiceSetup(context, { action: "setup", setup })).rejects.toMatchObject({ statusCode: 409 });
    expect(missing.update).not.toHaveBeenCalled();
    const valid = transaction("administrator", record);
    await updateInvoiceSetup(context, { action: "setup", setup });
    expect(valid.update).toHaveBeenCalledWith(expect.objectContaining({ kind: "subscription" }), { setup });
  });
  it("rejects foreign tenant records", async () => {
    mocks.read.mockResolvedValue({ exists: true, data: () => ({ ...record, tenantId: "tenant-b" }) });
    await expect(getInvoiceSetup("tenant-a")).rejects.toThrow("Invalid invoice agent subscription.");
  });
  it("rejects tenant IDs and administrator subscription requests", async () => {
    const invalid = response();
    await handler(request({ action: "subscribe", tenantId: "tenant-b" }), invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    mocks.context.mockResolvedValue({ ...context, role: "administrator" });
    const denied = response();
    await handler(request({ action: "subscribe" }), denied);
    expect(denied.status).toHaveBeenCalledWith(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("denies unauthenticated requests and invalid setup", async () => {
    mocks.context.mockRejectedValueOnce({ statusCode: 401 });
    const unauthenticated = response();
    await handler(request({ action: "subscribe" }), unauthenticated);
    expect(unauthenticated.status).toHaveBeenCalledWith(401);
    const invalid = response();
    await handler(request({ action: "setup", setup: { ...setup, defaultCurrency: "AUD" } }), invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
