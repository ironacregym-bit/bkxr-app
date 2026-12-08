import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../../../lib/firestoreClient";
import { FieldValue } from "@google-cloud/firestore";
import { memberRef } from "../../../../../lib/community-membership";
import { requireTenantContext } from "../../../../../lib/tenant-context";
import { z } from "zod";

type DayName =
  | "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";

const DAYS: DayName[] = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

function isEmail(s: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || "").trim());
}
function parseYMDorISOToDate(s: string): Date | null {
  if (!s) return null;
  // Allow YYYY-MM-DD or full ISO
  const iso = s.length === 10 ? `${s}T12:00:00` : s;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const actor = await requireTenantContext(req, res);
  if (!actor) return;
  if (!actor.admin) return res.status(403).json({ error: "Administrator access required" });
  const parsed = z.object({
    user_email: z.string().trim().email().max(254),
    workout_id: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
    recurring_day: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]),
    start_date: z.string().max(40),
    end_date: z.string().max(40),
    note: z.string().max(2000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid assignment" });

  const user_email = parsed.data.user_email.toLowerCase();
  const { workout_id, recurring_day, note } = parsed.data;
  const start_date_raw = parsed.data.start_date;
  const end_date_raw = parsed.data.end_date;

  if (!isEmail(user_email)) return res.status(400).json({ error: "Invalid user_email" });
  if (!workout_id) return res.status(400).json({ error: "workout_id is required" });
  if (!DAYS.includes(recurring_day)) return res.status(400).json({ error: "Invalid recurring_day" });

  const start_date = parseYMDorISOToDate(start_date_raw);
  const end_date = parseYMDorISOToDate(end_date_raw);
  if (!start_date || !end_date) return res.status(400).json({ error: "Invalid start/end date" });
  if (start_date.getTime() > end_date.getTime()) {
    return res.status(400).json({ error: "start_date must be on/before end_date" });
  }

  try {
    const col = firestore.collection("workout_assignments");
    const docRef = col.doc();
    const workoutRef = firestore.collection("workouts").doc(workout_id);
    const targetRef = memberRef(user_email);
    const now = new Date();

    const payload = {
      tenantId: actor.tenantId,
      assignment_id: docRef.id,
      user_email,
      workout_id,
      recurring_day,
      start_date,               // Firestore converts Date -> Timestamp
      end_date,                 // Firestore converts Date -> Timestamp
      status: "active" as const,
      created_at: now,
      created_by: actor.email,
      note: note || null,
    };

    const assigned = await firestore.runTransaction(async (tx) => {
      const target = await tx.get(targetRef);
      const workout = await tx.get(workoutRef);
      const targetData = target.data();
      const workoutData = workout.data();
      if (!target.exists || targetData?.tenantId !== actor.tenantId || targetData?.email !== user_email ||
          !workout.exists || workoutData?.tenantId !== actor.tenantId ||
          !["global", "private"].includes(workoutData?.visibility)) return false;
      if (workoutData.visibility === "private") {
        tx.update(workoutRef, { assigned_to: FieldValue.arrayUnion(user_email) });
      }
      tx.create(docRef, payload);
      return true;
    });
    if (!assigned) return res.status(404).json({ error: "Member or workout not found" });

    return res.status(201).json({ ok: true, assignment_id: docRef.id });
  } catch (err: any) {
    console.error("[admin/members/workouts/assign] error:", err?.message || err);
    return res.status(500).json({ error: "Failed to create assignment" });
  }
}
