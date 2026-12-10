import { randomUUID } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";
import { executionRef, runtimeEventsRef } from "@/lib/agent-logging";
import { INVOICE_AGENT_ID, requireInvoicePilot } from "@/lib/invoice-store";
import { getInvoiceSetup } from "@/lib/invoice-setup";
import { invoiceExtractionRequestSchema } from "@/lib/invoice-extraction-schemas";
import { extractInvoiceSuggestions } from "@/lib/invoice-extraction-model";

export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: "96kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  let execution: ReturnType<typeof executionRef> | undefined;
  let tenantId = "";
  let executionId = "";
  let started = false;
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    requireInvoicePilot(context.tenantId);
    if (!(await getInvoiceSetup(context.tenantId)).subscribed) throw new ApiError(403, "An invoice agent subscription is required.");
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json." });
    const parsed = invoiceExtractionRequestSchema.safeParse(req.body);
    if (!parsed.success || Buffer.byteLength(parsed.data.text, "utf8") > 80000) return res.status(400).json({ error: "Provide confirmed invoice text of at most 20,000 characters." });
    if (process.env.ENAIBLE_INVOICE_GEMINI_ENABLED !== "true" || !process.env.GEMINI_API_KEY) throw new ApiError(503, "Invoice AI extraction is not enabled.");
    tenantId = context.tenantId;
    executionId = randomUUID();
    execution = executionRef(tenantId, executionId);
    const today = new Date().toISOString().slice(0, 10);
    const usage = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId).collection("enaible_invoice_agent_settings").doc(`ai-usage-${today}`);
    const startedAt = new Date().toISOString();
    await adminDb.runTransaction(async (tx) => {
      const current = await tx.get(usage);
      const count = current.exists ? current.get("count") : 0;
      if ((current.exists && (current.get("tenantId") !== tenantId || current.get("agentId") !== INVOICE_AGENT_ID)) || !Number.isInteger(count) || count < 0) throw new Error("Invalid invoice AI usage record.");
      if (count >= 20) throw new ApiError(429, "Daily invoice AI extraction limit reached.");
      tx.set(usage, { tenantId, agentId: INVOICE_AGENT_ID, count: count + 1 });
      tx.create(execution!, { tenantId, agentId: INVOICE_AGENT_ID, executionId, status: "running", startedAt, createdBy: context.uid });
      tx.create(runtimeEventsRef(tenantId).doc(), { tenantId, agentId: INVOICE_AGENT_ID, executionId, level: "info", step: "started", createdAt: startedAt });
    });
    started = true;
    const result = await extractInvoiceSuggestions(parsed.data.text);
    const completedAt = new Date().toISOString();
    const batch = adminDb.batch();
    batch.update(execution, { status: "succeeded", completedAt });
    batch.create(runtimeEventsRef(tenantId).doc(), { tenantId, agentId: INVOICE_AGENT_ID, executionId, level: "info", step: "completed", createdAt: completedAt });
    await batch.commit();
    return res.status(200).json(result);
  } catch (error) {
    if (started && execution && tenantId && executionId) {
      try {
        const batch = adminDb.batch();
        const completedAt = new Date().toISOString();
        batch.update(execution, { status: "failed", completedAt });
        batch.create(runtimeEventsRef(tenantId).doc(), { tenantId, agentId: INVOICE_AGENT_ID, executionId, level: "error", step: "failed", createdAt: completedAt });
        await batch.commit();
      } catch {
        console.error("[EnAIble invoice extraction] Could not update execution status.");
      }
    }
    if (started) {
      console.error("[EnAIble invoice extraction] Extraction failed.");
      return res.status(502).json({ error: "Invoice extraction failed. Try again or enter the details manually." });
    }
    return sendApiError(res, error, "Could not start invoice extraction.");
  }
}
