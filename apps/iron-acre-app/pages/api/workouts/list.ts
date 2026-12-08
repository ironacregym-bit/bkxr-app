// pages/api/workouts/list.ts
import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../lib/firestoreClient"; // server Firestore (@google-cloud/firestore)
import { requireTenantContext } from "../../../lib/tenant-context";
import { canReadWorkout } from "../../../lib/workout-access";
import { z } from "zod";

/** Base row used by existing consumers; we extend it with recurring fields below */
type WorkoutRowBase = {
  workout_id: string;
  workout_name: string;
  visibility?: "global" | "private";
  focus?: string | null;
  notes?: string | null;
  owner_email?: string | null;
  kind: "gym" | "bxkr";
  created_at?: any;
};

/** Extended row with recurring assignment shape (optional on documents) */
type WorkoutRow = WorkoutRowBase & {
  workout_type?: string | null;
  // Recurring assignment fields
  recurring?: boolean;
  recurring_day?: string | null;
  recurring_start?: any | null; // Firestore Timestamp or ISO string
  recurring_end?: any | null;   // Firestore Timestamp or ISO string
  assigned_to?: string[] | null;
};

type ListResp = { items: WorkoutRow[] };

/** Strict discriminator:
 *  - workout_type === "gym_custom" => gym
 *  - otherwise default to bxkr
 */
function inferKind(data: FirebaseFirestore.DocumentData): "gym" | "bxkr" {
  const wt = String(data?.workout_type || "").toLowerCase();
  return wt === "gym_custom" ? "gym" : "bxkr";
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ListResp | { error: string }>
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const actor = await requireTenantContext(req, res);
  if (!actor) return;
  const query = z.object({
    q: z.string().max(200).optional(),
    visibility: z.enum(["global", "private"]).optional(),
    limit: z.coerce.number().int().min(1).max(1000).optional(),
    assigned_to_contains: z.string().trim().email().optional(),
  }).strict().safeParse(req.query);
  if (!query.success) return res.status(400).json({ error: "Invalid workout query" });
  if (query.data.assigned_to_contains && !actor.admin &&
      query.data.assigned_to_contains.toLowerCase() !== actor.email) {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.setHeader("Cache-Control", "no-store");

  try {
    const db = firestore;

    // Query params (all optional)
    const q = query.data.q?.trim().toLowerCase() || "";
    const visibility = query.data.visibility || "";
    const limit = query.data.limit ?? 300;

    // Optional server-side filter for recurring assignment by user email
    // e.g. /api/workouts/list?assigned_to_contains=user@example.com
    const assignedToContains =
      query.data.assigned_to_contains?.toLowerCase() || "";

    // Read newest first. We'll filter in-memory to keep index requirements simple.
    const snap = await db
      .collection("workouts")
      .where("tenantId", "==", actor.tenantId)
      .orderBy("created_at", "desc")
      .limit(limit)
      .get();

    const rows: WorkoutRow[] = snap.docs.filter((d) => canReadWorkout(d.data(), actor)).map((d) => {
      const data = d.data();
      const base: WorkoutRow = {
        workout_id: d.id,
        workout_name: data?.workout_name || "(unnamed)",
        visibility: data?.visibility || "global",
        focus: data?.focus ?? null,
        notes: data?.notes ?? null,
        owner_email: actor.admin || (typeof data?.owner_email === "string" &&
          data.owner_email.trim().toLowerCase() === actor.email) ? data?.owner_email ?? null : null,
        kind: inferKind(data),
        created_at: data?.created_at || null,

        // extra fields used by the weekly header for recurring expansion
        workout_type: data?.workout_type ?? null,
        recurring: Boolean(data?.recurring),
        recurring_day: data?.recurring_day ?? null,
        recurring_start: data?.recurring_start ?? null,
        recurring_end: data?.recurring_end ?? null,
        assigned_to: Array.isArray(data?.assigned_to)
          ? (actor.admin ? data.assigned_to as string[] : data.assigned_to.filter((email: unknown) =>
              typeof email === "string" && email.trim().toLowerCase() === actor.email))
          : null,
      };
      return base;
    });

    // In-memory filters
    const filteredByVisAndQuery = rows.filter((r) => {
      const visOk = visibility ? r.visibility === visibility : true;
      const qOk = q
        ? (r.workout_name?.toLowerCase().includes(q) ||
            (r.focus || "").toLowerCase().includes(q))
        : true;
      return visOk && qOk;
    });

    const filteredByAssignee = assignedToContains
      ? filteredByVisAndQuery.filter((r) =>
          (r.assigned_to || []).some(
            (em) => String(em || "").toLowerCase() === assignedToContains
          )
        )
      : filteredByVisAndQuery;

    return res.status(200).json({ items: filteredByAssignee });
  } catch (e: any) {
    console.error("[workouts/list] error:", e?.message || e);
    return res.status(500).json({ error: "Failed to list workouts" });
  }
}
