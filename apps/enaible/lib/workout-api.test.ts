import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({
  requireTenantContext: vi.fn(),
  requireRole: vi.fn(),
  listExercises: vi.fn(),
  executionRef: vi.fn(),
  draftsRef: vi.fn(),
  exercisesRef: vi.fn(),
  collection: vi.fn(),
  runTransaction: vi.fn(),
  requireAgentSubscription: vi.fn(),
}));
vi.mock("@/lib/server-auth", () => ({
  adminDb: { collection: mocks.collection, runTransaction: mocks.runTransaction },
  ApiError: class ApiError extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
  requireTenantContext: mocks.requireTenantContext,
  requireRole: mocks.requireRole,
  sendApiError: (res: NextApiResponse, error: { statusCode?: number; message?: string }) =>
    res.status(error.statusCode || 500).json({ error: error.message }),
}));
vi.mock("@/lib/workout-store", () => ({
  listExercises: mocks.listExercises,
  listRecentWorkouts: vi.fn(),
  draftsRef: mocks.draftsRef,
  exercisesRef: mocks.exercisesRef,
}));
vi.mock("@/lib/agent-logging", () => ({
  executionRef: mocks.executionRef,
  logAgentEvent: vi.fn(),
  runtimeEventsRef: vi.fn(),
}));
vi.mock("@/lib/agent-subscription", () => ({ requireAgentSubscription: mocks.requireAgentSubscription }));

import generateHandler from "../pages/api/workout/generate";
import logsHandler from "../pages/api/agents/logs";
import draftsHandler from "../pages/api/workout/drafts";
import importHandler from "../pages/api/workout/import";
import exercisesHandler from "../pages/api/workout/exercises";

function response() {
  const res = {
    setHeader: vi.fn(),
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  return res as Partial<NextApiResponse> as NextApiResponse;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireTenantContext.mockResolvedValue({ tenantId: "tenant-a", uid: "user-a", role: "owner" });
});

describe("workout and agent log API boundaries", () => {
  it("blocks generation when the organisation has no agent subscription", async () => {
    mocks.requireAgentSubscription.mockRejectedValueOnce({ statusCode: 403, message: "Subscription required" });
    const res = response();
    await generateHandler({
      method: "POST", headers: { "content-type": "application/json" },
      body: { classType: "Strength", classSize: 10, duration: 30, format: "", focus: "", requirements: "" },
    } as NextApiRequest, res);
    expect(mocks.requireAgentSubscription).toHaveBeenCalledWith("tenant-a", "workout-builder");
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.listExercises).not.toHaveBeenCalled();
  });
  it("blocks catalogue and approval writes, while retaining catalogue reads", async () => {
    const operations = [
      [importHandler, { exercises: [{ name: "Squat", equipment: "" }] }, "POST"],
      [exercisesHandler, { name: "Squat", equipment: "" }, "POST"],
      [exercisesHandler, { id: "squat" }, "DELETE"],
      [draftsHandler, { draftId: "draft1" }, "POST"],
    ] as const;
    for (const [handler, body, method] of operations) {
      mocks.requireAgentSubscription.mockRejectedValueOnce({ statusCode: 403, message: "Subscription required" });
      const res = response();
      await handler({ method, headers: { "content-type": "application/json" }, body } as NextApiRequest, res);
      expect(res.status).toHaveBeenCalledWith(403);
    }
    expect(mocks.runTransaction).not.toHaveBeenCalled();
    mocks.requireAgentSubscription.mockClear();
    mocks.listExercises.mockResolvedValue([]);
    const read = response();
    await exercisesHandler({ method: "GET", headers: {} } as NextApiRequest, read);
    expect(read.status).toHaveBeenCalledWith(200);
    expect(mocks.requireAgentSubscription).not.toHaveBeenCalled();
  });
  it("imports a valid preview atomically into the authenticated tenant", async () => {
    const transaction = { get: vi.fn().mockResolvedValue({ exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : 98 }), set: vi.fn(), create: vi.fn() };
    mocks.runTransaction.mockImplementation(async (callback) => callback(transaction));
    mocks.collection.mockReturnValue({ doc: () => ({ collection: () => ({ doc: () => ({ id: "counter" }) }) }) });
    mocks.exercisesRef.mockReturnValue({ doc: () => ({ id: "exercise" }) });
    const res = response();
    await importHandler({ method: "POST", headers: { "content-type": "application/json" }, body: { exercises: [{ name: "Squat", equipment: "" }, { name: "Row", equipment: "Cable" }] } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(mocks.exercisesRef).toHaveBeenCalledWith("tenant-a");
    expect(transaction.set).toHaveBeenCalledWith(expect.anything(), { tenantId: "tenant-a", count: 100 });
    expect(transaction.create).toHaveBeenCalledTimes(2);
    expect(transaction.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ tenantId: "tenant-a", createdBy: "user-a" }));
  });

  it("rejects foreign tenant fields and catalogue overflow without writes", async () => {
    const transaction = { get: vi.fn().mockResolvedValue({ exists: true, get: (field: string) => field === "tenantId" ? "tenant-a" : 100 }), set: vi.fn(), create: vi.fn() };
    mocks.runTransaction.mockImplementation(async (callback) => callback(transaction));
    mocks.collection.mockReturnValue({ doc: () => ({ collection: () => ({ doc: () => ({}) }) }) });
    mocks.exercisesRef.mockReturnValue({ doc: () => ({}) });
    const invalid = response();
    await importHandler({ method: "POST", headers: { "content-type": "application/json" }, body: { tenantId: "tenant-b", exercises: [{ name: "Squat", equipment: "" }] } } as NextApiRequest, invalid);
    expect(invalid.status).toHaveBeenCalledWith(400);
    expect(mocks.runTransaction).not.toHaveBeenCalled();
    const full = response();
    await importHandler({ method: "POST", headers: { "content-type": "application/json" }, body: { exercises: [{ name: "Squat", equipment: "" }] } } as NextApiRequest, full);
    expect(full.status).toHaveBeenCalledWith(409);
    expect(transaction.set).not.toHaveBeenCalled();
    expect(transaction.create).not.toHaveBeenCalled();
  });
  it("does not access exercise data when unauthenticated", async () => {
    mocks.requireTenantContext.mockRejectedValue({ statusCode: 401, message: "Authentication required" });
    const res = response();
    await generateHandler({ method: "POST", headers: {} } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mocks.listExercises).not.toHaveBeenCalled();
  });

  it("rejects a browser-supplied tenant ID before retrieving data", async () => {
    const res = response();
    await generateHandler({
      method: "POST", headers: { "content-type": "application/json" },
      body: { tenantId: "tenant-b", classType: "Strength", classSize: 10, duration: 30, format: "", focus: "", requirements: "" },
    } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.listExercises).not.toHaveBeenCalled();
  });

  it("refuses logs when the execution is from another tenant or agent", async () => {
    const res = response();
    mocks.executionRef.mockReturnValue({ get: async () => ({
      exists: true,
      get: (field: string) => field === "tenantId" ? "tenant-b" : "workout-builder",
    }) });
    await logsHandler({ method: "GET", query: { agentId: "workout-builder", executionId: "execution-1" } } as Partial<NextApiRequest> as NextApiRequest, res);
    expect(mocks.executionRef).toHaveBeenCalledWith("tenant-a", "execution-1");
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it.each([
    [{ tenantId: "tenant-b", agentId: "workout-builder", status: "draft" }, 404],
    [{ tenantId: "tenant-a", agentId: "workout-builder", status: "published" }, 409],
  ])("rejects foreign or already published drafts without writes", async (data, status) => {
    const transaction = { get: vi.fn().mockResolvedValue({ exists: true, data: () => data }), create: vi.fn(), update: vi.fn() };
    mocks.runTransaction.mockImplementation(async (callback) => callback(transaction));
    mocks.draftsRef.mockReturnValue({ doc: () => ({ id: "draft1" }) });
    mocks.collection.mockReturnValue({ doc: () => ({ collection: () => ({ doc: () => ({}) }) }) });
    const res = response();
    await draftsHandler({ method: "POST", headers: { "content-type": "application/json" }, body: { draftId: "draft1" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(transaction.create).not.toHaveBeenCalled();
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it("publishes a validated tenant draft exactly once in the transaction", async () => {
    const draftRef = { id: "draft1" };
    const exerciseRef = { id: "squat" };
    const publishedRef = { id: "draft1" };
    const workout = {
      title: "Session", overview: "Review before use",
      warmup: [{ exerciseId: "squat", instructions: "Move gently" }],
      strength: [], conditioning: [], core: [], cooldown: [], coachNotes: [],
    };
    const transaction = {
      get: vi.fn(async (ref) => ref === draftRef
        ? { exists: true, data: () => ({ tenantId: "tenant-a", agentId: "workout-builder", status: "draft", workout }) }
        : { exists: true, id: "squat", data: () => ({ tenantId: "tenant-a", name: "Squat", equipment: "" }) }),
      create: vi.fn(),
      update: vi.fn(),
    };
    mocks.runTransaction.mockImplementation(async (callback) => callback(transaction));
    mocks.draftsRef.mockReturnValue({ doc: () => draftRef });
    mocks.exercisesRef.mockReturnValue({ doc: () => exerciseRef });
    mocks.collection.mockReturnValue({ doc: () => ({ collection: () => ({ doc: () => publishedRef }) }) });
    const res = response();
    await draftsHandler({ method: "POST", headers: { "content-type": "application/json" }, body: { draftId: "draft1" } } as NextApiRequest, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mocks.exercisesRef).toHaveBeenCalledWith("tenant-a");
    expect(transaction.create).toHaveBeenCalledWith(publishedRef, expect.objectContaining({ tenantId: "tenant-a", approvedBy: "user-a", workout }));
    expect(transaction.update).toHaveBeenCalledWith(draftRef, expect.objectContaining({ status: "published", approvedBy: "user-a" }));
  });
});
