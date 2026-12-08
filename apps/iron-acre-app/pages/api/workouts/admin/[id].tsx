// File: pages/api/workouts/admin/[id].ts

import type { NextApiRequest, NextApiResponse } from "next";
import { adminDb as db } from "../../../../lib/firebaseAdmin";
import { requireTenantContext } from "../../../../lib/tenant-context";
import { z } from "zod";
/**
 * Admin workout fetch (Admin SDK)
 * - Loads workout doc + rounds + items
 * - Normalises Superset inner array: `superset_items` -> `items`
 * - Preserves strength blocks:
 *    - Single.strength
 *    - Superset.items[].strength
 * - Tolerates missing `order` by sorting in-memory
 *
 * Note:
 * This route uses the Firebase Admin SDK (adminDb). It bypasses Firestore security rules.
 * If you see PERMISSION_DENIED referencing an `...apps.googleusercontent.com` string,
 * that indicates a misconfigured Admin SDK project/credentials in lib/firebaseAdmin.
 */

export const config = { api: { bodyParser: false } };

type ApiError = { error: string; where?: string; details?: string };

function fail(res: NextApiResponse<ApiError>, whereStr: string, e?: any) {
  const msg = (e && (e.message || String(e))) || "Unknown error";
  console.error(`[workouts/admin/[id]] ${whereStr}:`, msg);
  return res.status(500).json({
    error: "Failed to load workout for admin",
    where: whereStr,
    details: msg,
  });
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<any | ApiError>) {
  try {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed" });
    }

    const actor = await requireTenantContext(req, res);
    if (!actor) return;
    if (!actor.admin) return res.status(403).json({ error: "Administrator access required" });
    const parsed = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/) }).strict().safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: "Invalid workout ID" });
    const workout_id = parsed.data.id;
    res.setHeader("Cache-Control", "no-store");

    // 1) Load workout doc
    let doc;
    try {
      doc = await db.collection("workouts").doc(workout_id).get();
    } catch (e) {
      return fail(res, "get(workout)", e);
    }

    if (!doc.exists) return res.status(404).json({ error: "Workout not found" });

    const base = doc.data() || {};
    if (base.tenantId !== actor.tenantId) return res.status(404).json({ error: "Workout not found" });

    // 2) Load rounds (ordered if possible)
    let roundsSnap;
    try {
      roundsSnap = await db.collection("workouts").doc(workout_id).collection("rounds").where("tenantId", "==", actor.tenantId).orderBy("order", "asc").get();
    } catch (e) {
      console.warn("[workouts/admin/[id]] orderBy(order) on rounds failed; retrying without orderBy");
      try {
        roundsSnap = await db.collection("workouts").doc(workout_id).collection("rounds").where("tenantId", "==", actor.tenantId).get();
      } catch (ee) {
        return fail(res, "get(rounds)", ee);
      }
    }

    // 3) Map rounds + items
    const rounds: any[] = [];

    for (const rDoc of roundsSnap.docs) {
      const rData = rDoc.data() || {};

      let itemsSnap;
      try {
        try {
          itemsSnap = await db
            .collection("workouts")
            .doc(workout_id)
            .collection("rounds")
            .doc(rDoc.id)
            .collection("items")
            .where("tenantId", "==", actor.tenantId)
            .orderBy("order", "asc")
            .get();
        } catch {
          itemsSnap = await db
            .collection("workouts")
            .doc(workout_id)
            .collection("rounds")
            .doc(rDoc.id)
            .collection("items")
            .where("tenantId", "==", actor.tenantId)
            .get();
        }
      } catch (e) {
        return fail(res, `get(items) for round ${rDoc.id}`, e);
      }

      const items = itemsSnap.docs.map((iDoc) => {
        const d = iDoc.data() || {};
        const out: any = { item_id: iDoc.id, ...d };

        const isSuperset =
          (d.type && String(d.type).toLowerCase() === "superset") ||
          d.is_superset === true;

        if (isSuperset) {
          const subs = Array.isArray(out.items)
            ? out.items
            : Array.isArray(d.superset_items)
            ? d.superset_items
            : [];

          out.items = subs.map((s: any) => ({
            exercise_id: s?.exercise_id ?? "",
            reps: s?.reps ?? null,
            weight_kg: s?.weight_kg ?? null,
            strength: s?.strength ?? null,
          }));
        }

        if (String(d.type || "").toLowerCase() === "single") {
          out.strength = d?.strength ?? null;
        }

        return out;
      });

      items.sort((a: any, b: any) => (a?.order ?? 0) - (b?.order ?? 0));

      rounds.push({
        round_id: rDoc.id,
        ...rData,
        items,
      });
    }

    rounds.sort((a: any, b: any) => (a?.order ?? 0) - (b?.order ?? 0));

    // 4) Normalise to warmup/main/finisher by name
    const key = (s: any) => String(s || "").toLowerCase().replace(/\s+/g, "");
    const byName = (n: string) => rounds.find((r) => key(r.name) === key(n)) || null;

    const warmup = byName("Warm Up") || byName("Warmup");
    const main = byName("Main Set") || byName("Main") || rounds.find((r) => (r?.order ?? 0) === 2) || null;
    const finisher = byName("Finisher");

    return res.status(200).json({
      workout_id: doc.id,
      ...base,
      warmup,
      main,
      finisher,
      _rounds: rounds,
    });
  } catch (err: any) {
    return fail(res, "unhandled", err);
  }
}
