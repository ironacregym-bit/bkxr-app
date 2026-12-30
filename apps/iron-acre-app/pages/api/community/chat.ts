import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { COMMUNITY_TENANT_ID, memberId } from "../../../lib/community-membership";
import { isAdminUser } from "../../../lib/trusted-admin";

const idSchema = z.string().regex(/^[a-f0-9]{64}$/);
const querySchema = z.object({ memberId: idSchema.optional() }).strict();
const messageSchema = z.object({ memberId: idSchema.optional(), text: z.string().trim().min(1).max(2000) }).strict();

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
  const admin = isAdminUser(session?.user);
  const parsed = req.method === "GET" ? querySchema.safeParse(req.query) : messageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid chat request" });
  const requestedId = parsed.data.memberId;
  const ownId = memberId(email);
  if (requestedId && requestedId !== ownId && !admin) return res.status(403).json({ error: "Forbidden" });
  const targetId = requestedId || ownId;
  const ref = firestore.collection("community_memberships").doc(targetId);
  try {
    if (req.method === "GET") {
      const snap = await ref.get();
      const member = snap.data();
      if (!snap.exists && targetId === ownId) {
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ messages: [] });
      }
      if (!snap.exists || member?.tenantId !== COMMUNITY_TENANT_ID ||
          typeof member.email !== "string" || memberId(member.email) !== targetId) {
        return res.status(403).json({ error: "Conversation unavailable" });
      }
      const messages = await ref.collection("community_messages").where("tenantId", "==", COMMUNITY_TENANT_ID)
        .orderBy("createdAt", "desc").limit(100).get();
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ messages: messages.docs.reverse().map((doc) => {
        const data = doc.data();
        return { id: doc.id, sender: data.sender, text: data.text, createdAt: data.createdAt };
      }) });
    }

    const body = messageSchema.parse(req.body);
    const now = new Date().toISOString();
    const message = ref.collection("community_messages").doc();
    const recipients = await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const member = snap.data();
      if ((!snap.exists && targetId !== ownId) || (snap.exists &&
          (member?.tenantId !== COMMUNITY_TENANT_ID ||
          typeof member.email !== "string" || memberId(member.email) !== targetId))) return null;
      const fromStaff = admin && targetId !== ownId;
      const targetEmail = fromStaff ? member!.email as string : email;
      const targets = fromStaff
        ? [targetEmail]
        : (process.env.IRON_ACRE_ADMIN_EMAILS || "").split(",")
            .map((value) => value.trim().toLowerCase())
            .filter((value) => z.string().email().safeParse(value).success && value !== email);
      const uniqueTargets = [...new Set(targets)];
      tx.set(message, {
        tenantId: COMMUNITY_TENANT_ID,
        sender: fromStaff ? "coach" : "member",
        senderEmail: email,
        text: body.text,
        createdAt: now,
      });
      tx.set(ref, { tenantId: COMMUNITY_TENANT_ID, email: targetEmail, lastMessageAt: now }, { merge: true });
      for (const recipient of uniqueTargets) {
        const href = fromStaff ? "/coach-chat" : `/admin/coach-inbox?memberId=${targetId}`;
        const notification = firestore.collection("user_notifications").doc(recipient).collection("items").doc();
        tx.set(notification, {
          tenantId: COMMUNITY_TENANT_ID,
          title: fromStaff ? "Message from your coach" : "New coach inbox message",
          message: "Open the app to read your message.",
          href,
          created_at: now,
          read_at: null,
          delivered_channels: ["in_app"],
          source_event: "coach_message",
        });
      }
      return uniqueTargets.map((recipient) => ({
        recipient,
        href: fromStaff ? "/coach-chat" : `/admin/coach-inbox?memberId=${targetId}`,
        title: fromStaff ? "Message from your coach" : "New coach inbox message",
      }));
    });
    if (!recipients) return res.status(403).json({ error: "Conversation unavailable" });
    for (const target of recipients) {
      try {
        const { sendPushIfOptedIn } = await import("../../../lib/notifications/push");
        await sendPushIfOptedIn(target.recipient, { title: target.title, body: "Open the app to read your message.", url: target.href });
      } catch (error) {
        console.error("[community/chat] push delivery failed", error);
      }
    }
    return res.status(201).json({ ok: true, id: message.id });
  } catch (error) {
    console.error("[community/chat]", error);
    return res.status(500).json({ error: "Unable to access chat" });
  }
}
