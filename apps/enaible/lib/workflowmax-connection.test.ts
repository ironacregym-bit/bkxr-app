import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  let queue = Promise.resolve();
  const snapshot = (path: string) => {
    const data = docs.get(path);
    return { exists: !!data, data: () => data, get: (field: string) => data?.[field] };
  };
  function ref(path: string): any {
    return { path, collection: (name: string) => collection(`${path}/${name}`) };
  }
  function collection(path: string): any { return { doc: (id: string) => ref(`${path}/${id}`) }; }
  const db = {
    collection,
    runTransaction: async (fn: (tx: any) => Promise<unknown>) => {
      let release!: () => void;
      const previous = queue;
      queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await fn({
          get: async (target: { path: string }) => snapshot(target.path),
          set: (target: { path: string }, value: Record<string, unknown>) => { docs.set(target.path, value); },
          update: (target: { path: string }, value: Record<string, unknown>) => {
            const old = docs.get(target.path);
            if (!old) throw new Error("Missing record");
            docs.set(target.path, { ...old, ...value });
          },
        });
      } finally { release(); }
    },
  };
  return {
    docs, db, exchange: vi.fn(), refresh: vi.fn(), write: vi.fn(), read: vi.fn(), verify: vi.fn(),
  };
});

vi.mock("./server-auth", () => ({
  adminDb: fake.db,
  ApiError: class ApiError extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
}));
vi.mock("./workflowmax-secrets", () => ({ writeWorkflowMaxSecret: fake.write, readWorkflowMaxSecret: fake.read, validateWorkflowMaxSecretConfiguration: () => {} }));
vi.mock("@pt/workflowmax", async (original) => {
  const actual = await original<typeof import("@pt/workflowmax")>();
  return {
    ...actual,
    exchangeAuthorizationCode: fake.exchange,
    refreshTokens: fake.refresh,
    WorkflowMaxReadClient: class {
      constructor(public input: { accountId: string; accessToken: string }) {}
      verifyAccount() { return fake.verify(this.input); }
    },
  };
});

import { beginWorkflowMaxConnection, completeWorkflowMaxConnection, disconnectWorkflowMax, workflowMaxClient, workflowMaxStatus } from "./workflowmax-connection";

const context = { uid: "manager", tenantId: "tenant-a", tenantName: "A", role: "owner" as const, email: null, name: null };
const accountId = "00000000-0000-4000-8000-000000000123";
const root = "enaible_tenants/tenant-a";
const connection = `${root}/integrations/workflowmax`;
const initialToken = { access_token: "access-secret", refresh_token: "refresh-secret", expires_in: 1800, token_type: "Bearer" };
let saved: { tenantId: string; accountId: string; accessToken: string; refreshToken: string };

beforeEach(() => {
  vi.clearAllMocks(); fake.docs.clear();
  vi.stubEnv("ENAIBLE_URL", "https://enaible.example.test");
  vi.stubEnv("WORKFLOWMAX_CLIENT_ID", accountId);
  vi.stubEnv("WORKFLOWMAX_CLIENT_SECRET", "client-secret");
  fake.docs.set(root, { tenantId: "tenant-a", status: "active" });
  fake.docs.set(`${root}/members/manager`, { tenantId: "tenant-a", userId: "manager", role: "owner" });
  fake.exchange.mockResolvedValue(initialToken);
  fake.verify.mockResolvedValue({ User: {}, Organization: {} });
  fake.write.mockImplementation(async (value) => { saved = value; return "secret/version/1"; });
  fake.read.mockImplementation(async () => saved);
});
afterEach(() => vi.unstubAllEnvs());

async function connected() {
  const { authorizationUrl } = await beginWorkflowMaxConnection(context, { accountId });
  const state = new URL(authorizationUrl).searchParams.get("state")!;
  await completeWorkflowMaxConnection(context, { state, code: "authorization-code" });
  return state;
}

describe("WorkflowMax connection lifecycle", () => {
  it("binds one-time OAuth state to the active tenant and manager without storing tokens in Firestore", async () => {
    const start = await beginWorkflowMaxConnection(context, { accountId });
    const state = new URL(start.authorizationUrl).searchParams.get("state")!;
    expect(JSON.stringify([...fake.docs])).not.toContain(state);
    await expect(completeWorkflowMaxConnection(context, { state: "a".repeat(43), code: "code" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(completeWorkflowMaxConnection({ ...context, tenantId: "tenant-b" }, { state, code: "code" })).rejects.toMatchObject({ statusCode: 403 });
    await completeWorkflowMaxConnection(context, { state, code: "code" });
    expect(fake.verify).toHaveBeenCalledWith({ accountId, accessToken: "access-secret" });
    expect(JSON.stringify([...fake.docs])).not.toContain("access-secret");
    expect(JSON.stringify([...fake.docs])).not.toContain("refresh-secret");
    expect(await workflowMaxStatus(context)).toEqual({ status: "connected", accountId });
    await expect(completeWorkflowMaxConnection(context, { state, code: "code" })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects expired state and revoked administrators before exchanging a code", async () => {
    const start = await beginWorkflowMaxConnection(context, { accountId });
    const state = new URL(start.authorizationUrl).searchParams.get("state")!;
    fake.docs.set(connection, { ...fake.docs.get(connection)!, expiresAt: Date.now() - 1 });
    await expect(completeWorkflowMaxConnection(context, { state, code: "code" })).rejects.toMatchObject({ statusCode: 409 });
    fake.docs.set(`${root}/members/manager`, { tenantId: "tenant-a", userId: "manager", role: "operator" });
    await expect(beginWorkflowMaxConnection(context, { accountId })).rejects.toMatchObject({ statusCode: 403 });
    expect(fake.exchange).not.toHaveBeenCalled();
  });

  it("fails closed when the provider account cannot be verified", async () => {
    fake.verify.mockRejectedValueOnce(new Error("provider failed"));
    await expect(connected()).rejects.toMatchObject({ statusCode: 502 });
    expect((await workflowMaxStatus(context)).status).toBe("needs_reconnect");
    expect(fake.write).not.toHaveBeenCalled();
  });

  it("serializes rotation and does not retry an uncertain refresh", async () => {
    await connected();
    fake.docs.set(connection, { ...fake.docs.get(connection)!, tokenExpiresAt: Date.now() + 1000 });
    let finish!: (value: typeof initialToken) => void;
    fake.refresh.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const first = workflowMaxClient(context);
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(workflowMaxClient(context)).rejects.toMatchObject({ statusCode: 409 });
    finish({ ...initialToken, access_token: "new-access", refresh_token: "new-refresh" });
    await first;
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    expect(saved.refreshToken).toBe("new-refresh");
    expect((await workflowMaxStatus(context)).status).toBe("connected");
    fake.docs.set(connection, { ...fake.docs.get(connection)!, tokenExpiresAt: Date.now() + 1000 });
    fake.refresh.mockRejectedValueOnce(new Error("uncertain"));
    await expect(workflowMaxClient(context)).rejects.toMatchObject({ statusCode: 502 });
    await expect(workflowMaxClient(context)).rejects.toMatchObject({ statusCode: 409 });
    expect((await workflowMaxStatus(context)).status).toBe("needs_reconnect");
  });

  it("does not restore a connection after it is disconnected during refresh", async () => {
    await connected();
    fake.docs.set(connection, { ...fake.docs.get(connection)!, tokenExpiresAt: Date.now() + 1000 });
    let finish!: (value: typeof initialToken) => void;
    fake.refresh.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const pending = workflowMaxClient(context);
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    await disconnectWorkflowMax(context);
    finish(initialToken);
    await expect(pending).rejects.toMatchObject({ statusCode: 409 });
    expect((await workflowMaxStatus(context)).status).toBe("disconnected");
  });
});
