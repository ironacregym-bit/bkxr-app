import firestore from "../firestoreClient";
import { COMMUNITY_TENANT_ID } from "../community-membership";

export interface RecentWorkout {
  id: string;
  workout_id?: string;
  workout_name?: string;
  workout_type?: string;
  focus?: string;
  notes?: string;
  recurring?: boolean;
  recurring_day?: string;
  is_benchmark?: boolean;
  created_at?: any;
}

export async function getRecentWorkouts(
  limit = 10
): Promise<RecentWorkout[]> {
  const snapshot = await firestore
    .collection("workouts")
    .where("tenantId", "==", COMMUNITY_TENANT_ID)
    .where("workout_type", "==", "Farm Strong")
    .where("visibility", "==", "global")
    .orderBy("created_at", "desc")
    .limit(limit)
    .get();

  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      workout_id: data.workout_id,
      workout_name: data.workout_name,
      workout_type: data.workout_type,
      focus: data.focus,
      notes: data.notes,
      recurring: data.recurring,
      recurring_day: data.recurring_day,
      is_benchmark: data.is_benchmark,
      created_at: data.created_at,
    };
  });
}
