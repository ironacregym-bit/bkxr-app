import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../lib/firestoreClient";
import { COMMUNITY_TENANT_ID, memberId } from "../../../lib/community-membership";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";
import { z } from "zod";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request" });
  try {
    const snap = await firestore.collection("community_memberships")
      .where("tenantId", "==", COMMUNITY_TENANT_ID).get();
    const members = snap.docs.flatMap((doc) => {
      const data = doc.data();
      return typeof data.email === "string" && memberId(data.email) === doc.id
        ? [{ id: doc.id, email: data.email, lastMessageAt: typeof data.lastMessageAt === "string" ? data.lastMessageAt : "" }]
        : [];
    }).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ members });
  } catch (error) {
    console.error("[admin/community-chat]", error);
    return res.status(500).json({ error: "Unable to load inbox" });
  }
}
