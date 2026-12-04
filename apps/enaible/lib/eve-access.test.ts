import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encode } from "next-auth/jwt";
import { signTenantCookie } from "./tenant-cookie";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), member: vi.fn(), session: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({
  ApiError: class ApiError extends Error { constructor(public statusCode: number, message: string) { super(message); } },
  adminDb: {
    collection: () => ({ doc: (id: string) => ({
      kind: "tenant", id, get: mocks.tenant,
      collection: (name: string) => ({ doc: (child: string) => ({
        kind: name === "members" ? "member" : name === "enaible_eve_settings" ? "quota" : "session", id: child,
        get: name === "members" ? mocks.member : mocks.session,
      }) }),
    }) }),
    runTransaction: mocks.transaction,
  },
}));
import { createEveSessionRecord, requireEveCaller, requireEveSession, reserveEveCodeExecution, reserveEveTurn } from "./eve-access";

const secret = "a".repeat(32);
const tenantSecret = "b".repeat(32);
const snapshot = (data: Record<string, unknown> | null) => ({
  exists: !!data, get: (name: string) => data?.[name],
});
async function request(options: { uid?: string; tenant?: string; origin?: string; method?: string; authorization?: string } = {}) {
  const uid = options.uid || "user-a";
  const token = await encode({ token: { sub: uid }, secret });
  const tenantCookie = signTenantCookie(uid, options.tenant || "tenant-a", tenantSecret);
  return new Request("https://example.test/eve/v1/enaible/sessions", {
    method: options.method || "POST",
    headers: {
      cookie: `enaible.session-token=${token}; enaible_active_tenant=${tenantCookie}`,
      origin: options.origin || "https://example.test",
      ...(options.authorization ? { authorization: options.authorization } : {}),
    },
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("ENAIBLE_EVE_TENANT_DEMO", "true");
  vi.stubEnv("ENAIBLE_NEXTAUTH_SECRET", secret);
  vi.stubEnv("ENAIBLE_SESSION_SECRET", tenantSecret);
  vi.stubEnv("ENAIBLE_URL", "https://example.test");
  mocks.tenant.mockResolvedValue(snapshot({ tenantId: "tenant-a", status: "active" }));
  mocks.member.mockResolvedValue(snapshot({ tenantId: "tenant-a", userId: "user-a", role: "owner" }));
});
afterEach(() => vi.unstubAllEnvs());

describe("Eve tenant access", () => {
  it("authenticates the app cookie and current persisted membership", async () => {
    await expect(requireEveCaller(await request())).resolves.toEqual({ tenantId: "tenant-a", uid: "user-a" });
    mocks.member.mockResolvedValueOnce(snapshot({ tenantId: "tenant-a", userId: "user-a", role: "operator" }));
    await expect(requireEveCaller(await request())).rejects.toMatchObject({ statusCode: 403 });
    mocks.tenant.mockResolvedValueOnce(snapshot({ tenantId: "tenant-a", status: "archived" }));
    await expect(requireEveCaller(await request())).rejects.toMatchObject({ statusCode: 403 });
  });
  it("rejects foreign origins, missing cookies, tenant forgery and disabled access", async () => {
    await expect(requireEveCaller(await request({ origin: "https://evil.test" }))).rejects.toMatchObject({ statusCode: 403 });
    const token = await encode({ token: { sub: "user-a" }, secret });
    const bearer = new Request("https://example.test/eve", { method: "POST", headers: { origin: "https://example.test", authorization: `Bearer ${token}` } });
    await expect(requireEveCaller(bearer)).rejects.toMatchObject({ statusCode: 401 });
    await expect(requireEveCaller(await request({ tenant: "tenant-b" }))).rejects.toMatchObject({ statusCode: 403 });
    vi.stubEnv("ENAIBLE_EVE_TENANT_DEMO", "false");
    await expect(requireEveCaller(await request())).rejects.toMatchObject({ statusCode: 503 });
  });
  it("binds sessions to their owner and tenant", async () => {
    const id = "eafcb64c-4c0c-4a46-959a-18a35a00da1d";
    const caller = { tenantId: "tenant-a", uid: "user-a" };
    mocks.session.mockResolvedValue(snapshot({ tenantId: "tenant-a", ownerId: "user-b", purpose: "synthetic-demo" }));
    await expect(requireEveSession(caller, id)).rejects.toMatchObject({ statusCode: 404 });
    mocks.session.mockResolvedValue(snapshot({ tenantId: "tenant-b", ownerId: "user-a", purpose: "synthetic-demo" }));
    await expect(requireEveSession(caller, id)).rejects.toMatchObject({ statusCode: 404 });
    mocks.session.mockResolvedValue(snapshot({ tenantId: "tenant-a", ownerId: "user-a", purpose: "synthetic-demo" }));
    await expect(requireEveSession(caller, id)).resolves.toBeUndefined();
    await expect(requireEveSession(caller, "../other")).rejects.toMatchObject({ statusCode: 400 });
  });
  it("rechecks membership before recording a new session", async () => {
    const tx = { get: vi.fn(async (ref: { kind: string }) => ref.kind === "tenant" ? snapshot({ tenantId: "tenant-a", status: "active" }) : snapshot(null)), create: vi.fn() };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    await expect(createEveSessionRecord({ tenantId: "tenant-a", uid: "user-a" })).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.create).not.toHaveBeenCalled();
  });
  it("counts failed turn attempts and denies foreign sessions and exhausted quota", async () => {
    const caller = { tenantId: "tenant-a", uid: "user-a" };
    const id = "eafcb64c-4c0c-4a46-959a-18a35a00da1d";
    let owner = "user-a";
    let turns = 19;
    const tx = {
      get: vi.fn(async (ref: { kind: string }) => {
        if (ref.kind === "tenant") return snapshot({ tenantId: "tenant-a", status: "active" });
        if (ref.kind === "member") return snapshot({ tenantId: "tenant-a", userId: "user-a", role: "owner" });
        if (ref.kind === "quota") return snapshot({ tenantId: "tenant-a", purpose: "synthetic-demo", sessions: 1, turns });
        return snapshot({ tenantId: "tenant-a", ownerId: owner, purpose: "synthetic-demo" });
      }),
      set: vi.fn(), create: vi.fn(),
    };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    await reserveEveTurn(caller, id);
    expect(tx.set).toHaveBeenCalledWith(expect.objectContaining({ kind: "quota" }), expect.objectContaining({ turns: 20, tenantId: "tenant-a" }));
    turns = 20;
    await expect(reserveEveTurn(caller, id)).rejects.toMatchObject({ statusCode: 429 });
    turns = 0; owner = "user-b";
    await expect(reserveEveTurn(caller, id)).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.set).toHaveBeenCalledTimes(1);
  });
  it("rechecks membership and enforces a separate daily Code Mode execution quota", async () => {
    let role = "owner";
    let count = 9;
    const tx = {
      get: vi.fn(async (ref: { kind: string }) => {
        if (ref.kind === "tenant") return snapshot({ tenantId: "tenant-a", status: "active" });
        if (ref.kind === "member") return snapshot({ tenantId: "tenant-a", userId: "user-a", role });
        return snapshot({ tenantId: "tenant-a", purpose: "synthetic-code", count });
      }),
      set: vi.fn(),
    };
    mocks.transaction.mockImplementation((fn) => fn(tx));
    const caller = { tenantId: "tenant-a", uid: "user-a" };
    await reserveEveCodeExecution(caller);
    expect(tx.set).toHaveBeenCalledWith(expect.anything(), { tenantId: "tenant-a", purpose: "synthetic-code", count: 10 });
    count = 10;
    await expect(reserveEveCodeExecution(caller)).rejects.toMatchObject({ statusCode: 429 });
    role = "operator"; count = 0;
    await expect(reserveEveCodeExecution(caller)).rejects.toMatchObject({ statusCode: 403 });
  });
});
