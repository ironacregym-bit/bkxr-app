import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({
  requireTenantContext: vi.fn(),
  requireRole: vi.fn(),
  collection: vi.fn(),
  runTransaction: vi.fn(),
}));
vi.mock("@/lib/server-auth", () => ({
  adminDb: { collection: mocks.collection, runTransaction: mocks.runTransaction },
  ApiError: class ApiError extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
  requireTenantContext: mocks.requireTenantContext,
  requireRole: mocks.requireRole,
  clearTenantCookieHeader: () => "clear",
  sendApiError: (res: NextApiResponse, error: { statusCode?: number; message?: string }) =>
    res.status(error.statusCode || 500).json({ error: error.message }),
}));

import handler from "../pages/api/organizations/manage";

function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireTenantContext.mockResolvedValue({ tenantId: "a", uid: "u", role: "owner" });
});

describe("organisation management", () => {
  it("rejects untrusted tenant IDs in rename requests", async () => {
    const res = response();
    await handler({ method: "PATCH", headers: { "content-type": "application/json" }, body: { name: "New name", tenantId: "other" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("rejects a caller without the required role", async () => {
    mocks.requireRole.mockImplementation(() => { throw { statusCode: 403, message: "Denied" }; });
    const res = response();
    await handler({ method: "DELETE", headers: { "content-type": "application/json" }, body: { confirm: "archive" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  it("renames only the authenticated tenant after rechecking membership", async () => {
    const updates = vi.fn();
    const tenant = { collection: (name: string) => name === "members" ? { doc: () => ({}) } : { limit: () => ({}) } };
    mocks.collection.mockReturnValue({ doc: (id: string) => { expect(id).toBe("a"); return tenant; } });
    const transaction = { get: vi.fn().mockResolvedValueOnce({ exists: true, get: (name: string) => name === "tenantId" ? "a" : "active" }).mockResolvedValueOnce({ exists: true, data: () => ({ tenantId: "a", userId: "u", role: "owner" }) }), update: updates };
    mocks.runTransaction.mockImplementation((fn) => fn(transaction));
    const res = response();
    await handler({ method: "PATCH", headers: { "content-type": "application/json" }, body: { name: " New name " } } as NextApiRequest, res);
    expect(mocks.collection).toHaveBeenCalledWith("enaible_tenants");
    expect(updates).toHaveBeenCalledWith(tenant, expect.objectContaining({ name: "New name", updatedBy: "u" }));
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("does not archive if a subscription record exists", async () => {
    const updates = vi.fn();
    const tenant = { collection: (name: string) => name === "members" ? { doc: () => ({}) } : { limit: () => ({}) } };
    mocks.collection.mockReturnValue({ doc: () => tenant });
    const transaction = { get: vi.fn().mockResolvedValueOnce({ exists: true, get: (name: string) => name === "tenantId" ? "a" : "active" }).mockResolvedValueOnce({ exists: true, data: () => ({ tenantId: "a", userId: "u", role: "owner" }) }).mockResolvedValueOnce({ empty: false }), update: updates };
    mocks.runTransaction.mockImplementation((fn) => fn(transaction));
    const res = response();
    await handler({ method: "DELETE", headers: { "content-type": "application/json" }, body: { confirm: "archive" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(updates).not.toHaveBeenCalled();
  });

  it("does not archive when an agent subscription record exists", async () => {
    const updates = vi.fn();
    const tenant = { collection: (name: string) => name === "members" ? { doc: () => ({}) } : { limit: () => ({}) } };
    mocks.collection.mockReturnValue({ doc: () => tenant });
    const transaction = { get: vi.fn().mockResolvedValueOnce({ exists: true, get: (name: string) => name === "tenantId" ? "a" : "active" }).mockResolvedValueOnce({ exists: true, data: () => ({ tenantId: "a", userId: "u", role: "owner" }) }).mockResolvedValueOnce({ empty: true }).mockResolvedValueOnce({ empty: false }), update: updates };
    mocks.runTransaction.mockImplementation((fn) => fn(transaction));
    const res = response();
    await handler({ method: "DELETE", headers: { "content-type": "application/json" }, body: { confirm: "archive" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(updates).not.toHaveBeenCalled();
  });

  it("refuses an archived tenant or revoked membership during the transaction", async () => {
    const updates = vi.fn();
    const tenant = { collection: () => ({ doc: () => ({}) }) };
    mocks.collection.mockReturnValue({ doc: () => tenant });
    const transaction = { get: vi.fn().mockResolvedValueOnce({ exists: true, get: (name: string) => name === "tenantId" ? "a" : "archived" }).mockResolvedValueOnce({ exists: true, data: () => ({ tenantId: "a", userId: "u", role: "owner" }) }), update: updates };
    mocks.runTransaction.mockImplementation((fn) => fn(transaction));
    const res = response();
    await handler({ method: "PATCH", headers: { "content-type": "application/json" }, body: { name: "New name" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(updates).not.toHaveBeenCalled();
  });

  it("archives for an owner and clears the active tenant cookie", async () => {
    const updates = vi.fn();
    const tenant = { collection: (name: string) => name === "members" ? { doc: () => ({}) } : { limit: () => ({}) } };
    mocks.collection.mockReturnValue({ doc: () => tenant });
    const transaction = { get: vi.fn().mockResolvedValueOnce({ exists: true, get: (name: string) => name === "tenantId" ? "a" : "active" }).mockResolvedValueOnce({ exists: true, data: () => ({ tenantId: "a", userId: "u", role: "owner" }) }).mockResolvedValueOnce({ empty: true }).mockResolvedValueOnce({ empty: true }), update: updates };
    mocks.runTransaction.mockImplementation((fn) => fn(transaction));
    const res = response();
    await handler({ method: "DELETE", headers: { "content-type": "application/json" }, body: { confirm: "archive" } } as NextApiRequest, res);
    expect(updates).toHaveBeenCalledWith(tenant, expect.objectContaining({ status: "archived", archivedBy: "u" }));
    expect(res.setHeader).toHaveBeenCalledWith("Set-Cookie", "clear");
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
