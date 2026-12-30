import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../pages/api/auth/[...nextauth]";
import { isAdminUser } from "./trusted-admin";

export async function requireTrustedAdmin(req: NextApiRequest, res: NextApiResponse): Promise<string | false> {
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user?.email) {
    res.status(401).json({ error: "Authentication required" });
    return false;
  }
  if (!isAdminUser(session.user)) {
    res.status(403).json({ error: "Administrator access required" });
    return false;
  }
  return session.user.email.trim().toLowerCase();
}
