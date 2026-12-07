import firestore from "../firestoreClient";

type Subscription = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

export async function pruneExpiredSubscriptions(email: string, expired: Subscription[]) {
  if (!expired.length) return;
  const ref = firestore.collection("web_push_subscriptions").doc(email);
  await firestore.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const current: Array<Subscription | null> = snapshot.exists && Array.isArray(snapshot.data()?.subs) ? snapshot.data()!.subs : [];
    const remaining = current.filter((entry) => !entry || !expired.some((old) =>
      old?.endpoint === entry.endpoint && old?.keys?.p256dh === entry.keys?.p256dh && old?.keys?.auth === entry.keys?.auth));
    if (remaining.length !== current.length) tx.set(ref, { subs: remaining, updated_at: new Date() }, { merge: true });
  });
}
