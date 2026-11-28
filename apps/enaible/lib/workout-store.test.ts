import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ collection: vi.fn(), doc: vi.fn(), subcollection: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), get: vi.fn() }));
vi.mock("./server-auth", () => ({
  adminDb: { collection: mocks.collection },
  ApiError: class ApiError extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
}));
import { listExercises, listRecentWorkouts } from "./workout-store";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.collection.mockReturnValue({ doc: mocks.doc });
  mocks.doc.mockReturnValue({ collection: mocks.subcollection });
  mocks.subcollection.mockReturnValue({ where: mocks.where, orderBy: mocks.orderBy });
  mocks.where.mockReturnValue({ limit: mocks.limit });
  mocks.orderBy.mockReturnValue({ limit: mocks.limit });
  mocks.limit.mockReturnValue({ get: mocks.get });
});

describe("exercise catalogue isolation", () => {
  it("constrains retrieval to the authenticated tenant's path and field", async () => {
    mocks.get.mockResolvedValue({ size: 1, docs: [{ id: "squat", data: () => ({ tenantId: "a", name: "Squat", equipment: "" }) }] });
    expect(await listExercises("a")).toEqual([{ id: "squat", name: "Squat", equipment: "" }]);
    expect(mocks.doc).toHaveBeenCalledWith("a");
    expect(mocks.subcollection).toHaveBeenCalledWith("enaible_workout_exercises");
    expect(mocks.where).toHaveBeenCalledWith("tenantId", "==", "a");
  });

  it("rejects a mismatched tenant or malformed stored record", async () => {
    mocks.get.mockResolvedValue({ size: 1, docs: [{ id: "squat", data: () => ({ tenantId: "b", name: "Squat", equipment: "" }) }] });
    await expect(listExercises("a")).rejects.toThrow("Invalid exercise record");
  });

  it("retrieves recent history only from the selected tenant", async () => {
    const workout = { title: "Session", overview: "A session", warmup: [{ exerciseId: "squat", instructions: "Move" }], strength: [], conditioning: [], core: [], cooldown: [], coachNotes: [] };
    mocks.get.mockResolvedValue({ docs: [{ data: () => ({ tenantId: "a", workout }) }] });
    expect(await listRecentWorkouts("a")).toEqual([{ title: "Session", exerciseIds: ["squat"] }]);
    expect(mocks.doc).toHaveBeenCalledWith("a");
    expect(mocks.subcollection).toHaveBeenCalledWith("enaible_published_workouts");
    expect(mocks.orderBy).toHaveBeenCalledWith("publishedAt", "desc");
    expect(mocks.limit).toHaveBeenCalledWith(10);
  });
});
