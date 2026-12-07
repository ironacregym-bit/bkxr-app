import { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { z } from "zod";

const dateSchema = z.iso.date();
const idSchema = z.string().min(1).max(1500).refine(
  (id) => !id.includes("/") && id !== "." && id !== ".."
);
const amountSchema = z.number().finite().nonnegative();
const logSchema = z.object({
  date: dateSchema.optional(),
  meal: z.string().trim().min(1).max(100).optional(),
  food: z.record(z.string(), z.unknown()).refine(
    (food) => JSON.stringify(food).length <= 16_384
  ),
  grams: z.union([amountSchema, z.null(), z.literal("")]).optional(),
  calories: amountSchema.default(0),
  protein: amountSchema.default(0),
  carbs: amountSchema.default(0),
  fat: amountSchema.default(0),
});

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!["GET", "POST", "DELETE"].includes(req.method || "")) {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user?.email) return res.status(401).json({ error: "Unauthorized" });
  res.setHeader("Cache-Control", "no-store");

  const userEmail = session.user.email;
  const todayKey = new Date().toISOString().slice(0, 10);

  if (req.method === "GET") {
    const query = z.object({ date: dateSchema.optional() }).safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: "Invalid date" });
    const date = query.data.date || todayKey;
    const snap = await firestore
      .collection("nutrition_logs")
      .doc(userEmail)
      .collection(date)
      .orderBy("created_at", "desc")
      .get();

    const entries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return res.json({ entries });
  }

  if (req.method === "POST") {
    const parsed = logSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid nutrition entry" });
    const body = parsed.data;

    const date = body.date || todayKey;

    const payload = {
      food: body.food,
      grams: body.grams === "" ? null : body.grams ?? null,
      portionLabel: null,
      meal: body.meal || "Other",
      calories: body.calories,
      protein: body.protein,
      carbs: body.carbs,
      fat: body.fat,
      created_at: new Date().toISOString(),
    };

    const ref = await firestore
      .collection("nutrition_logs")
      .doc(userEmail)
      .collection(date)
      .add(payload);

    return res.status(201).json({ id: ref.id, ...payload });
  }

  if (req.method === "DELETE") {
    const query = z.object({ id: idSchema, date: dateSchema.optional() }).safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: "Invalid entry or date" });
    const { id } = query.data;
    const date = query.data.date || todayKey;

    const docRef = firestore
      .collection("nutrition_logs")
      .doc(userEmail)
      .collection(date)
      .doc(id);

    await docRef.delete();
    return res.json({ ok: true });
  }

}
