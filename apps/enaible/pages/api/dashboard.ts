import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { dashboardSettingsSchema } from "@/lib/dashboard-schemas";
import { getDashboardMetrics, saveDashboardSettings } from "@/lib/dashboard-analytics";
import { ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";

export const config = { api: { bodyParser: { sizeLimit: "2kb" } } };
const querySchema = z.object({ days: z.enum(["7", "30", "90"]) }).strict();
const emptyQuery = z.object({}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    if (req.method === "GET") {
      requireRole(context, ["platform_admin", "owner", "administrator", "operator", "approver"]);
      const query = querySchema.safeParse(req.query);
      if (!query.success) throw new ApiError(400, "Choose a reporting period of 7, 30 or 90 days.");
      const days = query.data.days === "7" ? 7 : query.data.days === "30" ? 30 : 90;
      return res.status(200).json(await getDashboardMetrics(context, days));
    }
    if (req.method !== "PUT") {
      res.setHeader("Allow", "GET, PUT");
      return res.status(405).json({ error: "Method not allowed." });
    }
    requireRole(context, ["owner", "administrator"]);
    if (!emptyQuery.safeParse(req.query).success) throw new ApiError(400, "Invalid request.");
    if (!process.env.ENAIBLE_URL || req.headers.origin !== process.env.ENAIBLE_URL) throw new ApiError(403, "Invalid request origin.");
    if (req.headers["x-expected-organization"] !== context.tenantId) throw new ApiError(409, "Your selected organisation changed. Reload this page.");
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "Content-Type must be application/json.");
    const settings = dashboardSettingsSchema.safeParse(req.body);
    if (!settings.success) throw new ApiError(400, "Enter valid minutes, hourly cost and currency.");
    await saveDashboardSettings(context, settings.data);
    return res.status(200).json({ ok: true });
  } catch (error) {
    return sendApiError(res, error, "Could not load dashboard analytics.");
  }
}
