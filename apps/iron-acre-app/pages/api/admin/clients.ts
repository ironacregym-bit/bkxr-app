import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import firestore from "../../../lib/firestoreClient";
import { memberRef } from "../../../lib/community-membership";
import { requireTenantContext } from "../../../lib/tenant-context";
import { summariseClients } from "../../../lib/client-summary";

const MAX_USERS = 500;

const millis = (value: any): number =>
  typeof value?.toMillis === "function" ? value.toMillis() : Date.parse(value ?? "") || 0;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const actor = await requireTenantContext(req, res);
  if (!actor) return;
  if (!actor.admin) return res.status(403).json({ error: "Administrator access required" });
  if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request" });

  try {
    const now = Date.now();
    const [userSnap, completionSnap, workoutPlanSnap, programPlanSnap] = await Promise.all([
      firestore.collection("users").limit(MAX_USERS + 1).get(),
      firestore.collection("workoutCompletions")
        .where("completed_date", ">=", new Date(now - 30 * 86_400_000))
        .select("tenantId", "user_email", "completed_date").get(),
      firestore.collection("workout_assignments").where("tenantId", "==", actor.tenantId)
        .select("user_email", "status", "end_date").get(),
      firestore.collection("program_assignments").where("status", "==", "active")
        .select("user_email", "end_date").get(),
    ]);

    // Legacy user documents carry no tenantId, so drop anyone whose membership belongs elsewhere.
    const userDocs = userSnap.docs.slice(0, MAX_USERS).filter((doc) => doc.id.includes("@"));
    const memberships = userDocs.length ? await firestore.getAll(...userDocs.map((doc) => memberRef(doc.id))) : [];
    const users = userDocs
      .filter((_, index) => !memberships[index].exists || memberships[index].get("tenantId") === actor.tenantId)
      .map((doc) => ({ id: doc.id, data: doc.data() }));

    const completions = completionSnap.docs
      .map((doc) => doc.data())
      .filter((data) => !data.tenantId || data.tenantId === actor.tenantId)
      .map((data) => ({ email: String(data.user_email ?? ""), at: millis(data.completed_date) }));

    const plannedEmails = new Set<string>(
      [...workoutPlanSnap.docs.filter((doc) => doc.get("status") === "active"), ...programPlanSnap.docs]
        .filter((doc) => !doc.get("end_date") || millis(doc.get("end_date")) >= now)
        .map((doc) => String(doc.get("user_email") ?? "").toLowerCase()),
    );

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      clients: summariseClients({ users, completions, plannedEmails, now }),
      truncated: userSnap.size > MAX_USERS,
    });
  } catch (error) {
    console.error("[admin/clients]", error);
    return res.status(500).json({ error: "Unable to load clients" });
  }
}
