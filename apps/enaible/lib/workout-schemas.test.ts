import { describe, expect, it } from "vitest";
import { exerciseInputSchema, unknownExerciseIds, workoutOutputSchema, workoutRequestSchema } from "./workout-schemas";

const output = {
  title: "Session", overview: "A session", warmup: [{ exerciseId: "approved", instructions: "Move gently" }],
  strength: [], conditioning: [], core: [], cooldown: [], coachNotes: [],
};

describe("workout validation", () => {
  it("rejects malformed or unexpected requests", () => {
    const request = { classType: "Strength", classSize: 10, duration: 30, format: "", focus: "", requirements: "" };
    expect(workoutRequestSchema.safeParse(request).success).toBe(true);
    expect(workoutRequestSchema.safeParse({ ...request, classSize: 0 }).success).toBe(false);
    expect(workoutRequestSchema.safeParse({ ...request, tenantId: "other" }).success).toBe(false);
    expect(exerciseInputSchema.safeParse({ name: "", equipment: "" }).success).toBe(false);
  });

  it("rejects unsupported exercise IDs without treating valid JSON as grounded", () => {
    const parsed = workoutOutputSchema.parse(output);
    expect(unknownExerciseIds(parsed, [{ id: "approved", name: "Squat", equipment: "" }])).toEqual([]);
    expect(unknownExerciseIds(parsed, [{ id: "other", name: "Squat", equipment: "" }])).toEqual(["approved"]);
  });

  it("rejects malformed output and workouts with no movements", () => {
    expect(workoutOutputSchema.safeParse({ ...output, warmup: [{ exerciseId: "../other", instructions: "x" }] }).success).toBe(false);
    expect(workoutOutputSchema.safeParse({ ...output, warmup: [] }).success).toBe(false);
    expect(workoutOutputSchema.safeParse({ ...output, surprise: true }).success).toBe(false);
  });
});
