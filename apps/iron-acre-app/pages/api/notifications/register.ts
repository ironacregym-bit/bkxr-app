import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { pushEndpointId, pushRegistrationSchema } from "../../../lib/push-subscription";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  const parsed = pushRegistrationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid push subscription" });
  const subscription = { ...parsed.data.subscription, expirationTime: parsed.data.subscription.expirationTime ?? null };
  const userRef = firestore.collection("web_push_subscriptions").doc(email);
  const ownerRef = firestore.collection("web_push_endpoint_owners").doc(pushEndpointId(subscription.endpoint));
  try {
    const result = await firestore.runTransaction(async (tx) => {
      const owner = await tx.get(ownerRef);
      const user = await tx.get(userRef);
      if (owner.exists && owner.data()?.email !== email) return "conflict";
      const current: Array<{ endpoint?: string; expirationTime?: number | null; keys?: { p256dh?: string; auth?: string } }> =
        user.exists && Array.isArray(user.data()?.subs) ? user.data()!.subs : [];
      const existing = current.find((item) => item?.endpoint === subscription.endpoint);
      const unchanged = existing && existing.keys?.p256dh === subscription.keys.p256dh &&
        existing.keys?.auth === subscription.keys.auth && (existing.expirationTime ?? null) === subscription.expirationTime;
      if (!unchanged || current.filter((item) => item?.endpoint === subscription.endpoint).length !== 1) {
        tx.set(userRef, { email, subs: [subscription, ...current.filter((item) => item?.endpoint !== subscription.endpoint)].slice(0, 10), updated_at: new Date() }, { merge: true });
      }
      if (!owner.exists) tx.set(ownerRef, { email });
      return "ok";
    });
    if (result === "conflict") return res.status(409).json({ error: "This device is linked to another account. Re-enable notifications on this device." });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[notifications/register]", error);
    return res.status(500).json({ error: "Failed to register subscription" });
  }
}
