import { randomUUID } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { COMMUNITY_TENANT_ID, memberRef } from "../../../lib/community-membership";
import { calculateRewards } from "../../../lib/reward-score";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join"), displayName: z.string().trim().min(1).max(40) }).strict(),
  z.object({ action: z.literal("leave") }).strict(),
  z.object({ action: z.literal("refresh") }).strict(),
]);
const querySchema = z.object({ view: z.enum(["summary"]).optional() }).strict();

function completionDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    const date: unknown = value.toDate();
    return date instanceof Date ? date : null;
  }
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  return null;
}

async function scoreFor(email: string) {
  const snap = await firestore.collection("workoutCompletions")
    .where("tenantId", "==", COMMUNITY_TENANT_ID).where("user_email", "==", email).get();
  const dates = snap.docs.flatMap((doc) => {
    const date = completionDate(doc.data().completed_date);
    return date ? [date] : [];
  });
  return calculateRewards(dates);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  if (req.method === "POST" && req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return res.status(415).json({ error: "JSON required" });
  }
  const parsed = req.method === "POST" ? bodySchema.safeParse(req.body) : null;
  if (parsed && !parsed.success) return res.status(400).json({ error: "Invalid rewards request" });
  const query = req.method === "GET" ? querySchema.safeParse(req.query) : null;
  if (query && !query.success) return res.status(400).json({ error: "Invalid rewards query" });
  try {
    const ref = memberRef(email);
    const snap = await ref.get();
    const member = snap.data();
    if (!snap.exists || member?.tenantId !== COMMUNITY_TENANT_ID ||
        member?.email !== email || member?.status !== "approved") {
      return res.status(403).json({ error: "Approved membership required" });
    }

    if (req.method === "GET") {
      if (query?.success && query.data.view === "summary") {
        const score = await scoreFor(email);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ score });
      }
      const [score, leaderboard] = await Promise.all([
        scoreFor(email),
        firestore.collection("community_leaderboard").where("tenantId", "==", "global").get(),
      ]);
      const entries = leaderboard.docs.flatMap((doc) => {
        const row = doc.data();
        return row.month === score.month && typeof row.displayName === "string" &&
          Number.isInteger(row.monthlyPoints) && typeof row.updatedAt === "string"
          ? [{ id: doc.id, displayName: row.displayName, monthlyPoints: row.monthlyPoints, updatedAt: row.updatedAt }]
          : [];
      }).sort((a, b) => b.monthlyPoints - a.monthlyPoints || a.displayName.localeCompare(b.displayName));
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ score, optedIn: member.leaderboardOptIn === true, displayName: member.displayName ?? "", entries });
    }

    if (!parsed?.success) return res.status(400).json({ error: "Invalid rewards request" });
    const action = parsed.data;
    const score = action.action === "leave" ? null : await scoreFor(email);
    const result = await firestore.runTransaction(async (tx) => {
      const currentSnap = await tx.get(ref);
      const current = currentSnap.data();
      if (!currentSnap.exists || current?.tenantId !== COMMUNITY_TENANT_ID ||
          current?.email !== email || current?.status !== "approved") return "forbidden";
      if (action.action === "leave") {
        if (typeof current.leaderboardId === "string") {
          tx.delete(firestore.collection("community_leaderboard").doc(current.leaderboardId));
        }
        tx.update(ref, { leaderboardOptIn: false, displayName: null, leaderboardId: null });
        return "ok";
      }
      if (action.action === "refresh" && current.leaderboardOptIn !== true) return "not_joined";
      const name = action.action === "join" ? action.displayName : current.displayName;
      if (typeof name !== "string" || !name.trim()) return "not_joined";
      const boardId = typeof current.leaderboardId === "string" ? current.leaderboardId : randomUUID();
      tx.update(ref, { leaderboardOptIn: true, displayName: name, leaderboardId: boardId });
      tx.set(firestore.collection("community_leaderboard").doc(boardId), {
        tenantId: "global", displayName: name, month: score!.month,
        monthlyPoints: score!.monthlyPoints, updatedAt: new Date().toISOString(),
      });
      return "ok";
    });
    if (result === "forbidden") return res.status(403).json({ error: "Approved membership required" });
    if (result === "not_joined") return res.status(409).json({ error: "Join the leaderboard first" });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[community/rewards]", error);
    return res.status(500).json({ error: "Unable to load rewards" });
  }
}
