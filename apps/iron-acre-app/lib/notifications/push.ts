
// lib/notifications/push.ts
import { webpush } from "../webPush";
import firestore from "../firestoreClient";
import { pruneExpiredSubscriptions } from "./prune";

export async function sendPushIfOptedIn(email: string, payload: { title: string; body: string; url?: string }) {
  const doc = await firestore.collection("web_push_subscriptions").doc(email).get();
  const subs: any[] = (doc.exists && Array.isArray(doc.data()?.subs)) ? doc.data()!.subs : [];
  if (!subs.length) return { sent: 0 };

  const data = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-72.png",
  });

  let sent = 0;
  const expired: any[] = [];
  for (const s of subs) {
    try { await webpush.sendNotification(s, data); sent++; }
    catch (err: any) {
      const code = Number(err?.statusCode || 0);
      if (code === 404 || code === 410) expired.push(s);
    }
  }

  await pruneExpiredSubscriptions(email, expired);
  return { sent };
}
``
