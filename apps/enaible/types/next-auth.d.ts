import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      verifiedGoogleEmail?: string | null;
      verifiedGoogleAt?: number | null;
    } & DefaultSession["user"];
  }
}
