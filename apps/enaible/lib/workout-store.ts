import { adminDb, ApiError } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION } from "./collections";
import { exerciseInputSchema, workoutOutputSchema, type Exercise } from "./workout-schemas";

export function exercisesRef(tenantId: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId).collection("enaible_workout_exercises");
}

export function draftsRef(tenantId: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId).collection("enaible_workout_drafts");
}

export async function listExercises(tenantId: string): Promise<Exercise[]> {
  const snapshot = await exercisesRef(tenantId).where("tenantId", "==", tenantId).limit(101).get();
  if (snapshot.size > 100) throw new ApiError(409, "Exercise catalogue exceeds its limit.");
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    const parsed = exerciseInputSchema.safeParse({ name: data.name, equipment: data.equipment });
    if (!parsed.success || data.tenantId !== tenantId) throw new Error("Invalid exercise record");
    return { id: doc.id, ...parsed.data };
  });
}

export async function listRecentWorkouts(tenantId: string) {
  const snapshot = await adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId)
    .collection("enaible_published_workouts").orderBy("publishedAt", "desc").limit(10).get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    const workout = workoutOutputSchema.safeParse(data.workout);
    if (data.tenantId !== tenantId || !workout.success) throw new Error("Invalid published workout record");
    const sections = [workout.data.warmup, workout.data.strength, workout.data.conditioning, workout.data.core, workout.data.cooldown];
    return { title: workout.data.title, exerciseIds: [...new Set(sections.flat().map((item) => item.exerciseId))] };
  });
}
