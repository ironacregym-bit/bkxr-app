import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const fake = vi.hoisted(() => ({
  context: vi.fn(), start: vi.fn(), status: vi.fn(), disconnect: vi.fn(), complete: vi.fn(), client: vi.fn(), list: vi.fn(),
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
}));
vi.mock("@/lib/server-auth", () => ({
  ApiError: fake.ApiError,
  requireTenantContext: fake.context,
  requireRole: (context: { role: string }, allowed: string[]) => { if (!allowed.includes(context.role)) throw new fake.ApiError(403, "forbidden"); },
  sendApiError: (res: NextApiResponse, error: { statusCode?: number }) => res.status(error.statusCode || 500).json({ error: "Request failed" }),
}));
vi.mock("@/lib/workflowmax-connection", () => ({
  beginWorkflowMaxConnection: fake.start, workflowMaxStatus: fake.status, disconnectWorkflowMax: fake.disconnect,
  completeWorkflowMaxConnection: fake.complete, workflowMaxClient: fake.client,
}));
import connection from "../pages/api/workflowmax/connection";
import callback from "../pages/api/workflowmax/callback";
import data from "../pages/api/workflowmax/data";
import { ApiError } from "./server-auth";

const actor = { tenantId: "tenant-a", uid: "manager", role: "owner" };
const accountId = "00000000-0000-4000-8000-000000000123";
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn(), send: vi.fn(), redirect: vi.fn() };
  res.status.mockReturnValue(res);
  return res as unknown as NextApiResponse;
}
function request(input: object) { return input as NextApiRequest; }
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENAIBLE_URL", "https://example.test");
  fake.context.mockResolvedValue(actor);
  fake.start.mockResolvedValue({ authorizationUrl: "https://oauth.workflowmax.com/oauth/authorize" });
  fake.client.mockResolvedValue({ list: fake.list });
  fake.list.mockResolvedValue({ data: [] });
});
afterEach(() => vi.unstubAllEnvs());

it("requires a real session, same-origin request and validated account ID", async () => {
  fake.context.mockRejectedValueOnce(new ApiError(401, "Authentication required"));
  const unauthorized = response();
  await connection(request({ method: "POST", query: {}, headers: {}, body: { accountId } }), unauthorized);
  expect(unauthorized.status).toHaveBeenCalledWith(401);
  const foreign = response();
  await connection(request({ method: "POST", query: {}, headers: { origin: "https://evil.test", "content-type": "application/json" }, body: { accountId } }), foreign);
  expect(foreign.status).toHaveBeenCalledWith(403);
  fake.context.mockResolvedValueOnce({ ...actor, role: "operator" });
  const denied = response();
  await connection(request({ method: "POST", query: {}, headers: { origin: "https://example.test", "content-type": "application/json" }, body: { accountId } }), denied);
  expect(denied.status).toHaveBeenCalledWith(403);
  const invalid = response();
  await connection(request({ method: "POST", query: {}, headers: { origin: "https://example.test", "content-type": "application/json" }, body: { accountId: "bad" } }), invalid);
  expect(invalid.status).toHaveBeenCalledWith(400);
  expect(fake.start).not.toHaveBeenCalled();
  const valid = response();
  await connection(request({ method: "POST", query: {}, headers: { origin: "https://example.test", "content-type": "application/json" }, body: { accountId } }), valid);
  expect(fake.start).toHaveBeenCalledWith(actor, { accountId });
});

it("requires valid callback parameters and sends no code to the next page", async () => {
  const invalid = response();
  await callback(request({ method: "GET", query: { state: "bad", code: "secret" } }), invalid);
  expect(invalid.status).toHaveBeenCalledWith(400);
  expect(fake.complete).not.toHaveBeenCalled();
  const valid = response();
  await callback(request({ method: "GET", query: { state: "a".repeat(43), code: "secret" } }), valid);
  expect(fake.complete).toHaveBeenCalledWith(actor, { state: "a".repeat(43), code: "secret" });
  expect(valid.redirect).toHaveBeenCalledWith(303, "/workflowmax?result=connected");
});

it("rejects tenant IDs and invalid contact lookups before obtaining credentials", async () => {
  const invalid = response();
  await data(request({ method: "GET", query: { resource: "clients", tenantId: "tenant-b" } }), invalid);
  expect(invalid.status).toHaveBeenCalledWith(400);
  const missingContact = response();
  await data(request({ method: "GET", query: { resource: "contacts" } }), missingContact);
  expect(missingContact.status).toHaveBeenCalledWith(400);
  expect(fake.client).not.toHaveBeenCalled();
  const valid = response();
  await data(request({ method: "GET", query: { resource: "clients", page: "2" } }), valid);
  expect(fake.client).toHaveBeenCalledWith(actor);
  expect(fake.list).toHaveBeenCalledWith({ resource: "clients", page: 2, pageSize: undefined });
});
