
// pages/api/completions/range.ts
import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { completionQuerySchema, matchesSessionEmail } from "../../../lib/completion-query";

/** Safely normalise any Firestore/Date-like value to ISO string */
function isoFromAny(v: any): string | null {
  try {
    const d =
      v?.toDate?.() instanceof Date
        ? v.toDate()
        : v
        ? new Date(v)
        : null;
    if (!d || isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch {
    return null;
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  try {
    const session = await getServerSession(req, res, authOptions);
    if (!session?.user?.email) return res.status(401).json({ error: "Unauthorized" });

    const email = session.user.email.trim().toLowerCase();
    const parsed = completionQuerySchema.safeParse(req.query);
    if (!parsed.success || parsed.data.summary || parsed.data.workout_id || parsed.data.date || parsed.data.planned_workout_id) {
      return res.status(400).json({ error: "Invalid completion query" });
    }
    if (!matchesSessionEmail(parsed.data.email, email) || !matchesSessionEmail(parsed.data.user_email, email)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const { from, to, cursor: cursorId } = parsed.data;
    const limit = parsed.data.limit ?? 200;
    const userEmail = email;
    res.setHeader("Cache-Control", "no-store");

    // Build date range (inclusive)
    let fromDate: Date | null = null;
    let toDate: Date | null = null;

    if (from) {
      const f = new Date(from);
      if (!isNaN(f.getTime())) {
        f.setHours(0, 0, 0, 0);
        fromDate = f;
      }
    }
    if (to) {
      const t = new Date(to);
      if (!isNaN(t.getTime())) {
        t.setHours(23, 59, 59, 999);
        toDate = t;
      }
    }

    // Base query: by user, ordered by completed_date desc
    let q = firestore
      .collection("workoutCompletions")
      .where("user_email", "==", userEmail)
      .orderBy("completed_date", "desc") as FirebaseFirestore.Query;

    // Range filters if supplied
    if (fromDate && toDate) {
      q = q.where("completed_date", ">=", fromDate).where("completed_date", "<=", toDate);
    } else if (fromDate) {
      q = q.where("completed_date", ">=", fromDate);
    } else if (toDate) {
      q = q.where("completed_date", "<=", toDate);
    }

    // Cursor pagination
    if (cursorId) {
      const cursorDoc = await firestore.collection("workoutCompletions").doc(cursorId).get();
      if (!cursorDoc.exists || String(cursorDoc.data()?.user_email || "").trim().toLowerCase() !== email) {
        return res.status(400).json({ error: "Invalid cursor" });
      }
      q = q.startAfter(cursorDoc);
    }

    q = q.limit(limit);

    const snap = await q.get();
    const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

    // Normalise output (timestamps -> ISO)
    const results = docs.map((c) => {
      const completedIso =
        isoFromAny(c.completed_date) ||
        isoFromAny(c.started_at) ||
        isoFromAny(c.created_at);

      return {
        ...c,
        id: c.id,
        user_email: c.user_email || null,
        is_freestyle: c.is_freestyle === true || String(c.is_freestyle).toLowerCase() === "true",
        activity_type: c.activity_type ?? null,
        duration_minutes: Number.isFinite(Number(c.duration_minutes)) ? Number(c.duration_minutes) : null,
        calories_burned: Number.isFinite(Number(c.calories_burned)) ? Number(c.calories_burned) : null,
        rpe: Number.isFinite(Number(c.rpe)) ? Number(c.rpe) : null,

        is_benchmark: c.is_benchmark === true || String(c.is_benchmark).toLowerCase() === "true",
        benchmark_metrics: c.benchmark_metrics ?? null,

        workout_id: c.workout_id ?? null,
        sets_completed: Number.isFinite(Number(c.sets_completed)) ? Number(c.sets_completed) : null,
        weight_completed_with: Number.isFinite(Number(c.weight_completed_with)) ? Number(c.weight_completed_with) : null,

        completed_date: completedIso,            // ISO (normalised)
        started_at: isoFromAny(c.started_at),    // ISO
        created_at: isoFromAny(c.created_at),    // ISO
        updated_at: isoFromAny(c.updated_at),    // ISO

      };
    });

    const lastDoc = snap.docs[snap.docs.length - 1];
    const nextCursor = lastDoc ? lastDoc.id : null;

    return res.status(200).json({ results, nextCursor });
  } catch (err: any) {
    console.error("[completions/range] error:", err?.message || err);
    // If Firestore suggests a composite index (user_email + completed_date), build it in Firebase console.
    return res.status(500).json({ error: "Failed to fetch completions" });
  }
}
