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
  name: z.string().trim().min(1).max(200),
  description: z.string().max(4000).optional(),
  agent_type: z.string().max(100).optional(),
  provider: z.string().max(100).optional(),
  model: z.string().max(200).optional(),
  system_prompt: z.string().max(30000).optional(),
  tools: z.array(z.string().max(200)).max(100).optional(),
  rules: z.array(z.string().max(2000)).max(100).optional(),
}).strict();

/**
 * =====================================================
 * CREATE AGENT API
 * =====================================================
 *
 * Creates a new Agent Definition.
 *
 * Agents are stored in:
 *
 * ai_agents
 *
 * Future:
 *
 * - Tenant ownership
 * - Cost controls
 * - Permissions
 * - Templates
 *
 */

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
  if (!parsed.success) return res.status(400).json({ error: "Invalid agent definition" });
  try {
    const {
      id,
      name,
      description,
      agent_type,
      provider,
      model,
      system_prompt,
      tools,
      rules,
    } = parsed.data;

    await firestore
      .collection("ai_agents")
      .doc(id)
      .set({
        name,

        description:
          description || "",

        active: true,

        provider:
          provider || "google",

        model:
          model ||
          "gemini-2.5-flash",

        agent_type:
          agent_type || "custom",

        response_format:
          "json",

        tools:
          tools || [],

        rules:
          rules || [],

        system_prompt:
          system_prompt || "",

        created_at: new Date(),

        updated_at: new Date(),
      });

    return res.status(200).json({
      success: true,
    });

  } catch (error: any) {

    console.error("[agents/create]", error);
    return res.status(500).json({ error: "Failed to create agent" });

  }
}
