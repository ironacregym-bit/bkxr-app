import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { pushEndpointId, pushStatusSchema } from "../../../lib/push-subscription";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Unauthorized" });
  const parsed = pushStatusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid push endpoint" });
  try {
    const [user, owner] = await Promise.all([
      firestore.collection("web_push_subscriptions").doc(email).get(),
      firestore.collection("web_push_endpoint_owners").doc(pushEndpointId(parsed.data.endpoint)).get(),
    ]);
    const subs: Array<{ endpoint?: string; expirationTime?: number | null; keys?: { p256dh?: string; auth?: string } }> =
      user.exists && Array.isArray(user.data()?.subs) ? user.data()!.subs : [];
    const saved = subs.find((item) => item?.endpoint === parsed.data.endpoint);
    const submitted = parsed.data.subscription;
    return res.status(200).json({
      ok: true,
      endpoint_present: Boolean(saved),
      managed: owner.exists && owner.data()?.email === email,
      subscription_matches: Boolean(saved && submitted && saved.keys?.p256dh === submitted.keys.p256dh &&
        saved.keys?.auth === submitted.keys.auth && (saved.expirationTime ?? null) === (submitted.expirationTime ?? null)),
    });
  } catch (error) {
    console.error("[notifications/status]", error);
    return res.status(500).json({ error: "Failed to check notification status" });
  }
}
