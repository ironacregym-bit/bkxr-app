import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import firestore from "../../../lib/firestoreClient";
import { catalogImportSchema, foodSearchTerms } from "../../../lib/food-catalog";

export const config = { api: { bodyParser: { sizeLimit: "512kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const session = await getServerSession(req, res, authOptions);
  if (!session?.user?.email) return res.status(401).json({ error: "Authentication required" });

  try {
    const user = await firestore.collection("users").doc(session.user.email).get();
    if (!user.exists || user.data()?.role !== "admin") {
      return res.status(403).json({ error: "Administrator access required" });
    }

    const parsed = catalogImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid food catalogue", issues: parsed.error.issues });
    }

    const batch = firestore.batch();
    const now = new Date().toISOString();
    for (const food of parsed.data.foods) {
      batch.set(firestore.collection("foods").doc(`catalog-${food.code}`), {
        ...food,
        image: null,
        source: food.code.startsWith("cofid-") ? "cofid-2021" : "admin-import",
        search_terms: foodSearchTerms(food.name, food.brand),
        updated_at: now,
      });
    }
    await batch.commit();
    return res.status(200).json({ imported: parsed.data.foods.length });
  } catch (error) {
    console.error("[foods/import]", error);
    return res.status(500).json({ error: "Food catalogue import failed" });
  }
}
