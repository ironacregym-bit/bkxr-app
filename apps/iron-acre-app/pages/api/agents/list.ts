import type {
  NextApiRequest,
  NextApiResponse,
} from "next";

import firestore
  from "../../../lib/firestoreClient";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";
import { z } from "zod";

/**
 * =====================================================
 * LIST AGENTS API
 * =====================================================
 *
 * Returns all agent definitions
 * from Firestore.
 *
 * Used by:
 *
 * /admin/ai-agents
 *
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid query" });
  try {
    const snapshot =
      await firestore
        .collection(
          "ai_agents"
        )
        .get();

    const agents =
      snapshot.docs.map(
        (doc) => ({
          id: doc.id,
          ...doc.data(),
        })
      );

    return res.status(200).json({
      agents,
    });

  } catch (error: any) {

    return res.status(500).json({
      error:
        error.message ||
        "Failed to load agents",
    });

  }
}
