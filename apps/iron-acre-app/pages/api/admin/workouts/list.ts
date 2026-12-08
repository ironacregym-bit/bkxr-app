// /pages/api/admin/workouts/list.ts
import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../../lib/firestoreClient";
import { requireTenantContext } from "../../../../lib/tenant-context";
import { z } from "zod";

type WorkoutListItem = {
  workout_id: string;
  workout_name: string;
  workout_type?: string | null;
  focus?: string | null;
  visibility: "global" | "private";
  owner_email?: string | null;
  is_benchmark?: boolean;
  updated_at?: string | null;
  created_at?: string | null;
};

function toISO(ts: any): string | null {
  try {
    if (typeof ts?.toDate === "function") return ts.toDate().toISOString();
    if (typeof ts === "string") return ts;
  } catch {}
  return null;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const actor = await requireTenantContext(req, res);
  if (!actor) return;
  if (!actor.admin) return res.status(403).json({ error: "Administrator access required" });
  const parsed = z.object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    cursor: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).optional(),
  }).strict().safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid workout query" });
  const limit = parsed.data.limit ?? 50;
  const cursor = parsed.data.cursor;

  try {
    let q: FirebaseFirestore.Query = firestore
      .collection("workouts")
      .where("tenantId", "==", actor.tenantId)
      .where("workout_type", "==", "gym_custom")
      .orderBy("__name__")
      .limit(limit);

    if (cursor) q = q.startAfter(cursor);

    const snap = await q.get();

    const items: WorkoutListItem[] = [];

    for (const d of snap.docs) {
      const x = d.data() as any;
      const vis = (x.visibility as string) || "global";
      const owner = (x.owner_email as string) || null;

      items.push({
        workout_id: d.id,
        workout_name: x.workout_name || d.id,
        workout_type: x.workout_type ?? null,
        focus: x.focus ?? null,
        visibility: vis as "global" | "private",
        owner_email: owner,
        is_benchmark: !!x.is_benchmark,
        updated_at: toISO(x.updated_at),
        created_at: toISO(x.created_at),
      });
    }

    const nextCursor = snap.docs.length === limit ? snap.docs[snap.docs.length - 1].id : null;

    return res.status(200).json({ items, nextCursor });
  } catch (err: any) {
    console.error("[admin/workouts/list] error:", err?.message || err);
    return res.status(500).json({ error: "Server error" });
  }
}
