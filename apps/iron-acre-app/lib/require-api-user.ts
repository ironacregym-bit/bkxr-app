import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../pages/api/auth/[...nextauth]";

export async function requireApiUser(req: NextApiRequest, res: NextApiResponse): Promise<string | false> {
  const session = await getServerSession(req, res, authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) {
    res.status(401).json({ error: "Authentication required" });
    return false;
  }
  return email;
}
