
// pages/api/benchmarks/series.ts
import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { personalQuerySchema } from "../../../lib/personal-query";

type Row = {
  part: string;  // "Engine" | "Power" | "Core" | "Ladder" | "Load" | fallback name
  date: string;  // ISO
  weight: number | null;
  sets: number | null;
  workout_id?: string | null;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user?.email) return res.status(401).json({ error: "Unauthorized" });
  const parsed = personalQuerySchema(1000).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid query" });
  const email = session.user.email.trim().toLowerCase();
  if (parsed.data.email && parsed.data.email.toLowerCase() !== email) return res.status(403).json({ error: "Forbidden" });
  const { from, to } = parsed.data;
  const limit = parsed.data.limit ?? 500;
  res.setHeader("Cache-Control", "no-store");

  try {
    // Base query: user + date desc
    let q: FirebaseFirestore.Query = firestore
      .collection("workoutCompletions")
      .where("user_email", "==", email)
      .orderBy("completed_date", "desc");

    if (from) {
      q = q.where("completed_date", ">=", new Date(`${from}T00:00:00.000Z`));
    }
    if (to) {
      const end = new Date(`${to}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      q = q.where("completed_date", "<", end);
    }
    const snap = await q.limit(limit).get();
    const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

    const results: Row[] = [];

    for (const c of docs) {
      const dateIso =
        c.completed_date?.toDate?.() instanceof Date
          ? c.completed_date.toDate().toISOString()
          : c.completed_date
          ? new Date(c.completed_date).toISOString()
          : c.started_at?.toDate?.() instanceof Date
          ? c.started_at.toDate().toISOString()
          : c.started_at
          ? new Date(c.started_at).toISOString()
          : new Date().toISOString();

      const wid = c.workout_id ? String(c.workout_id) : null;

      // Preferred: structured per-part metrics
      const bm = c.benchmark_metrics as any | undefined;
      if (bm && typeof bm === "object") {
        const entries: [string, any][] = Object.entries(bm);
        for (const [key, val] of entries) {
          if (!val || typeof val !== "object") continue;

          // Normalise display name
          let partName = key.toString().trim();
          const map: Record<string, string> = {
            engine: "Engine",
            power: "Power",
            core: "Core",
            ladder: "Ladder",
            load: "Load",
          };
          partName = map[partName.toLowerCase()] || partName;

          const sets =
            val.rounds_completed != null ? Number(val.rounds_completed) :
            c.sets_completed != null ? Number(c.sets_completed) : null;

          const weight =
            val.weight_kg != null ? Number(val.weight_kg) :
            c.weight_completed_with != null ? Number(c.weight_completed_with) : null;

          results.push({
            part: partName,
            date: dateIso,
            weight: Number.isFinite(weight) ? weight : null,
            sets: Number.isFinite(sets) ? sets : null,
            workout_id: wid,
          });
        }
        continue; // We prefer benchmark_metrics when present
      }

      // Fallback: map a single row using generic fields (older docs)
      const isBenchmark =
        c.is_benchmark === true ||
        String(c.is_benchmark || "").toLowerCase() === "true";
      if (isBenchmark) {
        const part =
          c.focus ? String(c.focus) :
          c.workout_name ? String(c.workout_name) :
          "Benchmark";
        results.push({
          part,
          date: dateIso,
          weight: c.weight_completed_with != null ? Number(c.weight_completed_with) : null,
          sets: c.sets_completed != null ? Number(c.sets_completed) : null,
          workout_id: wid,
        });
      }
    }

    return res.status(200).json({ results });
  } catch (err: any) {
    console.error("[benchmarks/series] error:", err?.message || err);
    return res.status(500).json({ error: "Failed to build benchmark series" });
  }
}
