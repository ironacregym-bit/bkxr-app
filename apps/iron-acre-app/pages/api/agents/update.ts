import type {
  NextApiRequest,
  NextApiResponse,
} from "next";

import firestore
  from "../../../lib/firestoreClient";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";
import { z } from "zod";

const schema = z.object({
  id: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).optional(),
  system_prompt: z.string().max(30000).optional(),
  active: z.boolean().optional(),
  provider: z.string().max(100).optional(),
  model: z.string().max(200).optional(),
  agent_type: z.string().max(100).optional(),
  rules: z.array(z.string().max(2000)).max(100).optional(),
  tools: z.array(z.string().max(200)).max(100).optional(),
}).strict();

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 1) return res.status(400).json({ error: "Invalid agent update" });
  try {
    const {
      id,
      ...agent
    } = parsed.data;

    await firestore
      .collection(
        "ai_agents"
      )
      .doc(id)
      .update({
        ...agent,
        updated_at:
          new Date(),
      });

    return res.status(200).json({
      success: true,
    });

  } catch (error: any) {

    console.error("[agents/update]", error);
    return res.status(500).json({ error: "Failed to update agent" });

  }
}
