import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../pages/api/auth/[...nextauth]";
import firestore from "./firestoreClient";
import { COMMUNITY_TENANT_ID, memberRef } from "./community-membership";
import { isAdminUser } from "./trusted-admin";

export type TenantContext = { email: string; tenantId: string; admin: boolean };

export async function requireTenantContext(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<TenantContext | false> {
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) {
    res.status(401).json({ error: "Authentication required" });
    return false;
  }
  try {
    const ref = memberRef(email);
    const tenantId = await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        tx.create(ref, { tenantId: COMMUNITY_TENANT_ID, email });
        return COMMUNITY_TENANT_ID;
      }
      const data = snap.data();
      if (data?.tenantId !== COMMUNITY_TENANT_ID || data?.email !== email) return null;
      return data.tenantId as string;
    });
    if (!tenantId) {
      res.status(403).json({ error: "Membership identity mismatch" });
      return false;
    }
    return { email, tenantId, admin: isAdminUser(session?.user) };
  } catch (error) {
    console.error("[tenant-context] failed to load membership", error);
    res.status(500).json({ error: "Unable to verify membership" });
    return false;
  }
}
