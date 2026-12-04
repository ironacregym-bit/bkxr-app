import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ caller: vi.fn(), create: vi.fn(), session: vi.fn(), reserve: vi.fn(), send: vi.fn(), resolve: vi.fn() }));
vi.mock("eve/channels", () => ({
  defineChannel: (config: unknown) => config,
  POST: (path: string, handler: unknown) => ({ method: "POST", path, handler }),
  GET: (path: string, handler: unknown) => ({ method: "GET", path, handler }),
}));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
}));
vi.mock("@/lib/eve-access", () => ({
  requireEveCaller: mocks.caller, createEveSessionRecord: mocks.create, requireEveSession: mocks.session, reserveEveTurn: mocks.reserve,
}));
import channel from "../agent/channels/tenant-demo";

const routes = channel.routes as unknown as Array<{ path: string; handler: (request: Request, args: object) => Promise<Response> }>;
const route = (suffix: string) => routes.find((r) => r.path.endsWith(suffix))!.handler;
const context = { params: { id: "session-a" }, from: () => ({ send: mocks.send }), resolveSession: mocks.resolve };
const post = (body: unknown) => new Request("https://example.test/eve/v1/enaible/sessions", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.caller.mockResolvedValue({ uid: "user-a", tenantId: "tenant-a" });
  mocks.session.mockResolvedValue(undefined);
  mocks.reserve.mockResolvedValue(undefined);
  mocks.create.mockResolvedValue("new-id");
  mocks.send.mockResolvedValue({});
});
afterEach(() => vi.unstubAllEnvs());

describe("tenant Eve channel", () => {
  it("only creates records from an empty request", async () => {
    expect((await route("/sessions")(post({ tenantId: "other" }), context)).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect((await route("/sessions")(post({}), context)).status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith({ tenantId: "tenant-a", uid: "user-a" });
  });
  it("rejects oversized bodies before starting a session", async () => {
    const res = await route("/sessions")(post({ padding: "x".repeat(9000) }), context);
    expect(res.status).toBe(413);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("does not send to Eve before session ownership and strict input checks", async () => {
    const invalid = await route("/amounts")(post({ amountsPence: [1], tenantId: "tenant-b" }), context);
    expect(invalid.status).toBe(400);
    expect(mocks.send).not.toHaveBeenCalled();
    const valid = await route("/amounts")(post({ amountsPence: [1, 2] }), context);
    expect(valid.status).toBe(202);
    expect(mocks.session).toHaveBeenCalledWith({ tenantId: "tenant-a", uid: "user-a" }, "session-a");
    expect(mocks.reserve).toHaveBeenCalledWith({ tenantId: "tenant-a", uid: "user-a" }, "session-a");
    expect(mocks.send).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ auth: expect.objectContaining({ principalId: "user-a", attributes: { tenantId: "tenant-a" } }) }));
  });
  it("checks ownership before resolving session history", async () => {
    const { ApiError } = await import("@/lib/server-auth");
    mocks.session.mockRejectedValue(new ApiError(404, "Session not found."));
    const res = await route("/events")(new Request("https://example.test/eve/v1/enaible/sessions/a/events"), context);
    expect(res.status).toBe(404);
    expect(mocks.resolve).not.toHaveBeenCalled();
  });
  it("keeps Code Mode disabled by default and admits only structured synthetic amounts", async () => {
    vi.stubEnv("ENAIBLE_EVE_CODE_MODE_DEMO", "false");
    expect((await route("/code-amounts")(post({ amountsPence: [1] }), context)).status).toBe(503);
    expect(mocks.send).not.toHaveBeenCalled();
    vi.stubEnv("ENAIBLE_EVE_CODE_MODE_DEMO", "true");
    expect((await route("/code-amounts")(post({ amountsPence: [1], code: "arbitrary" }), context)).status).toBe(400);
    expect(mocks.send).not.toHaveBeenCalled();
    expect((await route("/code-amounts")(post({ amountsPence: [1, 2] }), context)).status).toBe(202);
    expect(mocks.session).toHaveBeenCalledWith({ tenantId: "tenant-a", uid: "user-a" }, "session-a");
    expect(mocks.reserve).toHaveBeenCalledWith({ tenantId: "tenant-a", uid: "user-a" }, "session-a");
    expect(mocks.send).toHaveBeenCalledWith(expect.stringContaining("synthetic_code_mode"), expect.any(Object));
  });
});
