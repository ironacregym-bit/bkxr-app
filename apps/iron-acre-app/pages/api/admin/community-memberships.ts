import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import firestore from "../../../lib/firestoreClient";
import { COMMUNITY_TENANT_ID, memberId } from "../../../lib/community-membership";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";

const decisionSchema = z.object({
  memberId: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum(["approved", "rejected"]),
}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const admin = await requireTrustedAdmin(req, res);
  if (!admin) return;
  if (req.method === "POST" && req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return res.status(415).json({ error: "JSON required" });
  }
  try {
    if (req.method === "GET") {
      if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request" });
      const snap = await firestore.collection("community_memberships")
        .where("tenantId", "==", COMMUNITY_TENANT_ID).get();
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ members: snap.docs.map((doc) => {
        const data = doc.data();
        return { id: doc.id, email: data.email, status: data.status, requestedAt: data.requestedAt };
      }) });
    }
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid decision" });
    const ref = firestore.collection("community_memberships").doc(parsed.data.memberId);
    const result = await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data();
      if (!snap.exists || data?.tenantId !== COMMUNITY_TENANT_ID ||
          typeof data.email !== "string" || memberId(data.email) !== snap.id) return false;
      tx.update(ref, {
        status: parsed.data.status,
        reviewedAt: new Date().toISOString(),
        reviewedBy: admin,
        updatedAt: new Date().toISOString(),
        ...(parsed.data.status === "rejected" ? { leaderboardOptIn: false, leaderboardId: null, displayName: null } : {}),
      });
      if (parsed.data.status === "rejected" && typeof data.leaderboardId === "string") {
        tx.delete(firestore.collection("community_leaderboard").doc(data.leaderboardId));
      }
      return true;
    });
    if (!result) return res.status(404).json({ error: "Membership not found" });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[admin/community-memberships]", error);
    return res.status(500).json({ error: "Unable to review membership" });
  }
}
