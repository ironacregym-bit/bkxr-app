import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { createEnaibleAuthAdapter } from "./enaible-auth-adapter";
import { z } from "zod";

export function verifiedGoogleEmail(profile: unknown): string | null {
  const parsed = z.object({ email: z.string().email().max(254), email_verified: z.literal(true) }).passthrough().safeParse(profile);
  return parsed.success ? parsed.data.email.trim().toLowerCase() : null;
}

const enaibleOrigin =
  process.env.ENAIBLE_URL ||
  process.env.NEXTAUTH_URL ||
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.NODE_ENV === "production"
      ? undefined
      : "http://localhost:3003");

if (enaibleOrigin) {
  process.env.NEXTAUTH_URL = enaibleOrigin;
  process.env.NEXTAUTH_URL_INTERNAL = enaibleOrigin;
}

const providers: NextAuthOptions["providers"] = [];
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (googleClientId && googleClientSecret) {
  providers.push(
    GoogleProvider({
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      // Google verification lets legacy profiles retain their tenant IDs.
      allowDangerousEmailAccountLinking: true,
      authorization: {
        params: { prompt: "select_account" },
      },
    })
  );
}

const secureCookies = process.env.NODE_ENV === "production";
const cookiePrefix = `${secureCookies ? "__Secure-" : ""}enaible.`;
const sharedCookieOptions = {
  sameSite: "lax" as const,
  path: "/",
  secure: secureCookies,
};
const httpOnlyCookieOptions = {
  ...sharedCookieOptions,
  httpOnly: true,
};

const enaibleCookies: NonNullable<NextAuthOptions["cookies"]> = {
  sessionToken: {
    name: `${cookiePrefix}session-token`,
    options: httpOnlyCookieOptions,
  },
  callbackUrl: {
    name: `${cookiePrefix}callback-url`,
    options: sharedCookieOptions,
  },
  csrfToken: {
    name: `${cookiePrefix}csrf-token`,
    options: httpOnlyCookieOptions,
  },
  pkceCodeVerifier: {
    name: `${cookiePrefix}pkce.code_verifier`,
    options: { ...httpOnlyCookieOptions, maxAge: 900 },
  },
  state: {
    name: `${cookiePrefix}state`,
    options: { ...httpOnlyCookieOptions, maxAge: 900 },
  },
  nonce: {
    name: `${cookiePrefix}nonce`,
    options: httpOnlyCookieOptions,
  },
};

export const authOptions: NextAuthOptions = {
  secret:
    process.env.ENAIBLE_NEXTAUTH_SECRET || process.env.NEXTAUTH_SECRET,
  adapter: createEnaibleAuthAdapter(),
  providers,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  cookies: enaibleCookies,
  callbacks: {
    async signIn({ account, profile }) {
      return account?.provider === "google" && verifiedGoogleEmail(profile) !== null;
    },
    async jwt({ token, user, account, profile }) {
      if (user?.id) token.sub = user.id;
      if (account) {
        const email = account.provider === "google" ? verifiedGoogleEmail(profile) : null;
        if (email) {
          token.verifiedGoogleEmail = email;
          token.verifiedGoogleAt = Date.now();
        } else {
          delete token.verifiedGoogleEmail;
          delete token.verifiedGoogleAt;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        session.user.verifiedGoogleEmail = typeof token.verifiedGoogleEmail === "string" ? token.verifiedGoogleEmail : null;
        session.user.verifiedGoogleAt = typeof token.verifiedGoogleAt === "number" ? token.verifiedGoogleAt : null;
      }
      return session;
    },
  },
};
