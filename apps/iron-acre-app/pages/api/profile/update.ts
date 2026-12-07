import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { profileUpdateFields, profileUpdateSchema } from "../../../lib/profile-update";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid profile fields" });
  try {
    await firestore.collection("users").doc(email).set(profileUpdateFields(parsed.data), { merge: true });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[profile/update]", error);
    return res.status(500).json({ error: "Failed to update profile" });
  }
}
