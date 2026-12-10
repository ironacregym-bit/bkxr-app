import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { getInvoiceSetup, invoiceSetupSchema, updateInvoiceSetup } from "@/lib/invoice-setup";
import { requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subscribe") }).strict(),
  z.object({ action: z.literal("setup"), setup: invoiceSetupSchema }).strict(),
]);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    if (!z.object({}).strict().safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    if (req.method === "GET") {
      return res.status(200).json({
        ...await getInvoiceSetup(context.tenantId),
        canSubscribe: context.role === "owner",
        pilotAvailable: Boolean(process.env.ENAIBLE_FREE_TEST_TENANT_ID && process.env.ENAIBLE_FREE_TEST_TENANT_ID === context.tenantId),
        organisationName: context.tenantName,
      });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json." });
    const parsed = actionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid invoice agent setup." });
    if (parsed.data.action === "subscribe") requireRole(context, ["owner"]);
    await updateInvoiceSetup(context, parsed.data);
    return res.status(200).json({ ...await getInvoiceSetup(context.tenantId), canSubscribe: context.role === "owner", organisationName: context.tenantName });
  } catch (error) {
    return sendApiError(res, error, "Could not manage invoice agent setup.");
  }
}
