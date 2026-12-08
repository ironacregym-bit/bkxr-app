import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { COMMUNITY_TENANT_ID, memberRef } from "../../../lib/community-membership";

const schema = z.object({
  movementKeys: z.array(z.string().trim().min(1).max(200).refine((value) => !value.includes("/"))).max(20)
    .refine((values) => new Set(values).size === values.length),
}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  if (req.method === "GET" && !z.object({}).strict().safeParse(req.query).success) {
    return res.status(400).json({ error: "Invalid request" });
  }
  if (req.method === "POST" && req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return res.status(415).json({ error: "JSON required" });
  }
  const parsed = req.method === "POST" ? schema.safeParse(req.body) : null;
  if (parsed && !parsed.success) return res.status(400).json({ error: "Invalid settings" });

  const member = memberRef(email);
  const settings = member.collection("progress_preferences").doc("settings");
  try {
    if (req.method === "GET") {
      const membership = await member.get();
      const data = membership.data();
      if (membership.exists && (data?.tenantId !== COMMUNITY_TENANT_ID || data?.email !== email)) {
        return res.status(403).json({ error: "Membership identity mismatch" });
      }
      if (!membership.exists) {
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ movementKeys: [] });
      }
      const snap = await settings.get();
      const saved = snap.data();
      if (snap.exists && (saved?.tenantId !== COMMUNITY_TENANT_ID || saved?.userEmail !== email)) {
        return res.status(403).json({ error: "Settings identity mismatch" });
      }
      const validation = schema.safeParse({ movementKeys: saved?.movementKeys ?? [] });
      if (!validation.success) return res.status(500).json({ error: "Invalid saved settings" });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(validation.data);
    }

    if (!parsed?.success) return res.status(400).json({ error: "Invalid settings" });
    const result = await firestore.runTransaction(async (tx) => {
      const membership = await tx.get(member);
      const data = membership.data();
      if (membership.exists && (data?.tenantId !== COMMUNITY_TENANT_ID || data?.email !== email)) return false;
      const currentSettings = await tx.get(settings);
      const current = currentSettings.data();
      if (currentSettings.exists && (current?.tenantId !== COMMUNITY_TENANT_ID || current?.userEmail !== email)) return false;
      if (!membership.exists) tx.set(member, { tenantId: COMMUNITY_TENANT_ID, email });
      tx.set(settings, { tenantId: COMMUNITY_TENANT_ID, userEmail: email, movementKeys: parsed.data.movementKeys });
      return true;
    });
    if (!result) return res.status(403).json({ error: "Membership identity mismatch" });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[progress/settings]", error);
    return res.status(500).json({ error: "Unable to access progress settings" });
  }
}
