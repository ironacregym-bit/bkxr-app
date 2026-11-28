import type { NextApiRequest, NextApiResponse } from "next";
import {
  activeTenantCookieHeader,
  adminDb,
  ApiError,
  requireUser,
  sendApiError,
} from "@/lib/server-auth";
import { selectOrganizationSchema, tenantRoleSchema } from "@/lib/schemas";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "@/lib/collections";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    return res.status(415).json({ error: "Content-Type must be application/json" });
  }
  const parsed = selectOrganizationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "A valid organisation is required" });
  }

  try {
    const user = await requireUser(req, res);
    const tenantRef = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(parsed.data.tenantId);
    const [tenantSnapshot, memberSnapshot] = await Promise.all([
      tenantRef.get(),
      tenantRef.collection("members").doc(user.uid).get(),
    ]);
    const membership = memberSnapshot.data();
    const role = tenantRoleSchema.safeParse(membership?.role);

    if (
      !memberSnapshot.exists ||
      !tenantSnapshot.exists ||
      tenantSnapshot.get("tenantId") !== parsed.data.tenantId ||
      !isActiveTenant(tenantSnapshot.get("status")) ||
      membership?.userId !== user.uid ||
      membership?.tenantId !== parsed.data.tenantId ||
      !role.success
    ) {
      throw new ApiError(
        403,
        "You are not a member of this organisation"
      );
    }

    res.setHeader(
      "Set-Cookie",
      activeTenantCookieHeader(user.uid, parsed.data.tenantId)
    );
    return res.status(204).end();
  } catch (error) {
    return sendApiError(res, error, "Could not select the organisation");
  }
}
