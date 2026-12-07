import type { NextApiRequest, NextApiResponse } from "next";
import { GoogleGenAI } from "@google/genai";
import { requireTrustedAdmin } from "../../../lib/require-trusted-admin";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "AI service is not configured" });
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response =
      await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: "Reply with OK",
      });

    return res.status(200).json({
      success: true,
      response: response.text,
    });
  } catch (err: any) {
    console.error(err);

    return res.status(500).json({
      success: false,
      error: "AI test failed",
    });
  }
}
