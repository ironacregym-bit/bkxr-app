import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { pushEndpointId, pushEndpointSchema } from "../../../lib/push-subscription";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  const parsed = pushEndpointSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid push endpoint" });
  const endpoint = parsed.data.endpoint;
  const userRef = firestore.collection("web_push_subscriptions").doc(email);
  const ownerRef = firestore.collection("web_push_endpoint_owners").doc(pushEndpointId(endpoint));
  try {
    await firestore.runTransaction(async (tx) => {
      const user = await tx.get(userRef);
      const owner = await tx.get(ownerRef);
      const current: Array<{ endpoint?: string }> = user.exists && Array.isArray(user.data()?.subs) ? user.data()!.subs : [];
      const remaining = current.filter((item) => item?.endpoint !== endpoint);
      if (remaining.length !== current.length) tx.set(userRef, { subs: remaining, updated_at: new Date() }, { merge: true });
      if (owner.exists && owner.data()?.email === email) tx.delete(ownerRef);
    });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[notifications/unregister]", error);
    return res.status(500).json({ error: "Failed to unregister subscription" });
  }
}
