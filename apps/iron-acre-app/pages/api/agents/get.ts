import type {
  NextApiRequest,
  NextApiResponse,
} from "next";

import firestore
  from "../../../lib/firestoreClient";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";
import { z } from "zod";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  const parsed = z.object({ id: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/) }).strict().safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid agent ID" });
  try {
    const { id } = parsed.data;

    const doc =
      await firestore
        .collection(
          "ai_agents"
        )
        .doc(String(id))
        .get();

    if (!doc.exists) {
      return res.status(404).json({
        error:
          "Agent not found",
      });
    }

    return res.status(200).json({
      agent: {
        id: doc.id,
        ...doc.data(),
      },
    });

  } catch (error: any) {

    console.error("[agents/get]", error);
    return res.status(500).json({ error: "Failed to load agent" });

  }
}
