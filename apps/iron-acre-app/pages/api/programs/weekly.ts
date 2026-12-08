// pages/api/programs/weekly.ts
import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../lib/firestoreClient";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import { hasRole } from "../../../lib/rbac";
import { requireTenantContext } from "../../../lib/tenant-context";
import { canReadWorkout } from "../../../lib/workout-access";

type SimpleWorkoutRef = {
  id: string;
  name?: string;
  order?: number;
  programId?: string;
};

type ProgramsWeeklyResponse = {
  weekStartYMD: string;
  weekEndYMD: string;
  days: Record<string, SimpleWorkoutRef[]>;
  debug: {
    programsMatched: number;
    programsActiveInWeek: number;
    scheduleRowsRead: number;
    uniqueWorkoutIds: number;
    assignmentsMatched?: number;
  };
};

const WORKOUTS_COLLECTION = "workouts";
const PROGRAMS_COLLECTION = "programs";
const PROGRAM_ASSIGNMENTS_COLLECTION = "program_assignments";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function isYMD(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function formatYMD(d: Date): string {
  return d.toLocaleDateString("en-CA");
}

function parseYMD(ymd: string): Date {
  const [y, m, dd] = ymd.split("-").map(Number);
  return new Date(y, m - 1, dd, 0, 0, 0, 0);
}

function startOfAlignedWeek(d: Date): Date {
  const day = d.getDay();
  const diffToMon = (day + 6) % 7;
  const s = new Date(d);
  s.setDate(d.getDate() - diffToMon);
  s.setHours(0, 0, 0, 0);
  return s;
}

function endOfAlignedWeek(d: Date): Date {
  const s = startOfAlignedWeek(d);
  const e = new Date(s);
  e.setDate(s.getDate() + 6);
  e.setHours(23, 59, 59, 999);
  return e;
}

function toDate(v: any): Date | null {
  try {
    if (!v) return null;
    if (typeof v?.toDate === "function") return v.toDate();
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function normaliseDayOfWeek(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;

  if (typeof v === "number" && Number.isFinite(v)) {
    return v;
  }

  const asNum = Number(v);
  if (Number.isFinite(asNum)) {
    return asNum;
  }

  const s = String(v || "").trim().toLowerCase();
  if (!s) return null;

  const idx = DAY_NAMES.findIndex((dn) => dn.toLowerCase() === s);
  return idx >= 0 ? idx : null;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ProgramsWeeklyResponse | { error: string }>
) {
  try {
    const session = await getServerSession(req, res, authOptions);

    if (!session) {
      return res.status(401).json({ error: "Not signed in" });
    }

    if (!hasRole(session, ["user", "gym", "admin"])) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const actor = await requireTenantContext(req, res);
    if (!actor) return;

    const userEmail = String((session.user as any)?.email || "").trim().toLowerCase();
    if (!userEmail) {
      return res.status(400).json({ error: "Unable to resolve user email" });
    }

    const weekQ = String(req.query.week || formatYMD(new Date()));
    if (!isYMD(weekQ)) {
      return res.status(400).json({ error: "Invalid week format. Use YYYY-MM-DD." });
    }

    const weekDate = parseYMD(weekQ);
    const weekStart = startOfAlignedWeek(weekDate);
    const weekEnd = endOfAlignedWeek(weekDate);

    const weekStartYMD = formatYMD(weekStart);
    const weekEndYMD = formatYMD(weekEnd);

    const weekDays: Date[] = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(weekStart.getDate() + i);
      d.setHours(0, 0, 0, 0);
      return d;
    });

    const days: Record<string, SimpleWorkoutRef[]> = {};
    for (const d of weekDays) {
      days[formatYMD(d)] = [];
    }

    let assignmentsMatched = 0;
    let programsActiveInWeek = 0;
    let scheduleRowsRead = 0;

    const assignmentsSnap = await firestore
      .collection(PROGRAM_ASSIGNMENTS_COLLECTION)
      .where("user_email", "==", userEmail)
      .where("status", "==", "active")
      .get();

    assignmentsMatched = assignmentsSnap.docs.length;

    const placements: Array<{
      ymd: string;
      workoutId: string;
      order: number;
      programId: string;
    }> = [];
    const workoutIds = new Set<string>();

    for (const assignmentDoc of assignmentsSnap.docs) {
      const assignment = assignmentDoc.data() as any;

      const programId = String(assignment?.program_id || "").trim();
      if (!programId) continue;

      const assignmentStartRaw = toDate(assignment?.start_date);
      const assignmentEndRaw = toDate(assignment?.end_date);
      const assignmentWeeks = Number(assignment?.weeks || 0);

      if (!assignmentStartRaw) continue;

      const assignmentStart = startOfDay(assignmentStartRaw);

      let assignmentEndExclusive: Date | null = null;

      if (assignmentEndRaw) {
        const assignmentEndDay = startOfDay(assignmentEndRaw);
        assignmentEndExclusive = addDays(assignmentEndDay, 1);
      } else if (assignmentWeeks > 0) {
        assignmentEndExclusive = startOfDay(addDays(assignmentStart, assignmentWeeks * 7));
      }

      if (!assignmentEndExclusive) continue;

      if (assignmentEndExclusive <= weekStart || assignmentStart > weekEnd) continue;

      const programDoc = await firestore.collection(PROGRAMS_COLLECTION).doc(programId).get();
      if (!programDoc.exists) continue;

      programsActiveInWeek += 1;

      const scheduleSnap = await programDoc.ref.collection("schedule").get();
      scheduleRowsRead += scheduleSnap.size;

      const scheduleRows = scheduleSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() || {}) }))
        .map((row: any) => {
          const workoutId = String(row.workout_id || "").trim();
          const dayOfWeek = normaliseDayOfWeek(row.day_of_week);
          const order = Number(row.order ?? 0);
          return {
            id: String(row.id || ""),
            workoutId,
            dayOfWeek,
            order,
          };
        })
        .filter((r) => r.workoutId && r.dayOfWeek !== null);

      scheduleRows.sort((a, b) => {
        const da = Number(a.dayOfWeek ?? 99);
        const db = Number(b.dayOfWeek ?? 99);
        if (da !== db) return da - db;

        const oa = Number(a.order ?? 0);
        const ob = Number(b.order ?? 0);
        if (oa !== ob) return oa - ob;

        return String(a.id).localeCompare(String(b.id));
      });

      for (const row of scheduleRows) {
        for (const day of weekDays) {
          if (day.getDay() !== row.dayOfWeek) continue;

          if (day < assignmentStart || day >= assignmentEndExclusive) continue;

          const ymd = formatYMD(day);
          placements.push({
            ymd,
            workoutId: row.workoutId,
            order: row.order,
            programId,
          });
          workoutIds.add(row.workoutId);
        }
      }
    }

    const nameMap = new Map<string, string | undefined>();

    if (workoutIds.size) {
      const ids = Array.from(workoutIds);
      const snaps = await Promise.all(
        ids.map((id) => firestore.collection(WORKOUTS_COLLECTION).doc(id).get())
      );

      snaps.forEach((s) => {
        if (!s.exists) return;
        const w = s.data() as any;
        if (!canReadWorkout(w, actor)) return;
        const name =
          typeof w?.workout_name === "string"
            ? w.workout_name
            : typeof w?.name === "string"
            ? w.name
            : undefined;
        nameMap.set(s.id, name);
      });
    }

    const perDaySeen = new Map<string, Map<string, number>>();
    const perDayProgram = new Map<string, Map<string, string>>();

    for (const p of placements) {
      if (!nameMap.has(p.workoutId)) continue;
      const existing = perDaySeen.get(p.ymd) || new Map<string, number>();
      const existingProg = perDayProgram.get(p.ymd) || new Map<string, string>();

      const prevOrder = existing.get(p.workoutId);
      if (prevOrder == null || p.order < prevOrder) {
        existing.set(p.workoutId, p.order);
        existingProg.set(p.workoutId, p.programId);
      }

      perDaySeen.set(p.ymd, existing);
      perDayProgram.set(p.ymd, existingProg);
    }

    for (const [ymd, byId] of perDaySeen.entries()) {
      const byProg = perDayProgram.get(ymd) || new Map<string, string>();

      const arr: SimpleWorkoutRef[] = Array.from(byId.entries())
        .map(([wid, order]) => ({
          id: wid,
          name: nameMap.get(wid),
          order,
          programId: byProg.get(wid),
        }))
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

      days[ymd] = arr;
    }

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      weekStartYMD,
      weekEndYMD,
      days,
      debug: {
        programsMatched: assignmentsMatched,
        assignmentsMatched,
        programsActiveInWeek,
        scheduleRowsRead,
        uniqueWorkoutIds: workoutIds.size,
      },
    });
  } catch (err: any) {
    console.error("[programs/weekly] error:", err?.message || err);
    return res.status(500).json({ error: "Failed to build programs weekly" });
  }
}
