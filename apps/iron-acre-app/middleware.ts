import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { apiAccessPolicy, canAccessApi } from "./lib/api-access-policy";

export async function middleware(req: NextRequest) {
  const policy = apiAccessPolicy(req.nextUrl.pathname, req.method);
  if (policy === "external") return NextResponse.next();

  const token = await getToken({ req });
  const status = canAccessApi(policy, token?.email, token?.role);
  if (status !== 200) {
    return NextResponse.json(
      { error: status === 401 ? "Authentication required" : "Administrator access required" },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.next();
}

export const config = { matcher: ["/api/:path*"] };
