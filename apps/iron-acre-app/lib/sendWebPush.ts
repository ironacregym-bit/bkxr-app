
// lib/sendWebPush.ts
import firestore from "./firestoreClient";
import { webpush } from "./webPush";
import { pruneExpiredSubscriptions } from "./notifications/prune";

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  data?: Record<string, string>;
};

type SendResult = {
  ok: true;
  sent: number;
  failed: number;
  pruned?: string[]; // last 10 chars of pruned endpoints for quick diagnostics
};

export async function sendToUser(email: string, payload: PushPayload): Promise<SendResult> {
  const doc = await firestore.collection("web_push_subscriptions").doc(email).get();
  const subs: any[] = (doc.exists && Array.isArray(doc.data()?.subs)) ? (doc.data()!.subs as any[]) : [];
  if (subs.length === 0) return { ok: true, sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const expired: any[] = [];
  const prunedTails: string[] = [];

  for (const sub of subs) {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload));
      sent++;
    } catch (err: any) {
      failed++;

      const status = Number(err?.statusCode ?? NaN);
      const endpointTail = typeof sub?.endpoint === "string"
        ? sub.endpoint.slice(-10)
        : "unknown-endpoint";

      // Log a compact diagnostic to server logs
      console.warn("[push] send failed", {
        status: Number.isNaN(status) ? "n/a" : status,
        endpointTail,
        message: err?.message,
      });

      if (status === 404 || status === 410) {
        prunedTails.push(endpointTail);
        expired.push(sub);
      }
    }
  }

  await pruneExpiredSubscriptions(email, expired);

  return prunedTails.length > 0
    ? { ok: true, sent, failed, pruned: prunedTails }
    : { ok: true, sent, failed };
}
