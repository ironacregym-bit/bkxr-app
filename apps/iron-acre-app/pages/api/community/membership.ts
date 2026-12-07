import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { COMMUNITY_TENANT_ID, memberRef } from "../../../lib/community-membership";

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
  if (req.method === "GET" && !z.object({}).strict().safeParse(req.query).success) {
    return res.status(400).json({ error: "Invalid request" });
  }
  if (req.method === "POST" && !z.object({}).strict().safeParse(req.body).success) {
    return res.status(400).json({ error: "Invalid request" });
  }

  try {
    const ref = memberRef(email);
    if (req.method === "POST") {
      const status = await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.data();
        if (snap.exists && (data?.tenantId !== COMMUNITY_TENANT_ID || data?.email !== email)) {
          throw new Error("Membership identity mismatch");
        }
        if (data?.status === "approved" || data?.status === "pending") return data.status;
        const now = new Date().toISOString();
        tx.set(ref, {
          tenantId: COMMUNITY_TENANT_ID,
          email,
          status: "pending",
          requestedAt: now,
          updatedAt: now,
          reviewedAt: null,
          reviewedBy: null,
        }, { merge: true });
        return "pending";
      });
      return res.status(200).json({ status });
    }
    const snap = await ref.get();
    const data = snap.data();
    if (snap.exists && (data?.tenantId !== COMMUNITY_TENANT_ID || data?.email !== email)) {
      throw new Error("Membership identity mismatch");
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ status: data?.status ?? "none" });
  } catch (error) {
    console.error("[community/membership]", error);
    return res.status(500).json({ error: "Unable to access membership" });
  }
}
