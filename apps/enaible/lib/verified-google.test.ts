import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@pt/firebase/admin", () => ({ adminDb: {} }));
vi.mock("./enaible-auth-adapter", () => ({ createEnaibleAuthAdapter: () => ({}) }));
vi.mock("next-auth/next", () => ({ getServerSession: mocks.session }));
import { authOptions, verifiedGoogleEmail } from "./auth";
import { requireVerifiedGoogleUser } from "./server-auth";

beforeEach(() => vi.clearAllMocks());

describe("verified Google identity", () => {
  it("only accepts explicitly verified Google email claims", () => {
    expect(verifiedGoogleEmail({ email: "Alice@Example.com", email_verified: true })).toBe("alice@example.com");
    expect(verifiedGoogleEmail({ email: "alice@example.com", email_verified: false })).toBeNull();
    expect(verifiedGoogleEmail({ email: "alice@example.com" })).toBeNull();
  });
  it("stamps a verified email only at Google sign-in", async () => {
    const callbacks = authOptions.callbacks!;
    const user = { id: "u", email: "stored@example.com" };
    const account = { provider: "google", providerAccountId: "google-id", type: "oauth" as const };
    const profile = { sub: "google-id", email: "Alice@Example.com", email_verified: true };
    const unverified = { ...profile, email_verified: false };
    expect(await callbacks.signIn!({ user, account, profile })).toBe(true);
    expect(await callbacks.signIn!({ user, account, profile: unverified })).toBe(false);
    const token = await callbacks.jwt!({ token: {}, user, account, profile, trigger: "signIn", isNewUser: false });
    expect(token.verifiedGoogleEmail).toBe("alice@example.com");
    expect(token.verifiedGoogleAt).toEqual(expect.any(Number));
  });
  it("requires a fresh verified claim for accepting invitations", async () => {
    const req = {} as NextApiRequest;
    const res = {} as NextApiResponse;
    mocks.session.mockResolvedValueOnce(null);
    await expect(requireVerifiedGoogleUser(req, res)).rejects.toMatchObject({ statusCode: 401 });
    mocks.session.mockResolvedValueOnce({ user: { id: "u", email: "alice@example.com" } });
    await expect(requireVerifiedGoogleUser(req, res)).rejects.toMatchObject({ statusCode: 403 });
    mocks.session.mockResolvedValueOnce({ user: { id: "u", verifiedGoogleEmail: "alice@example.com", verifiedGoogleAt: Date.now() - 11 * 60000 } });
    await expect(requireVerifiedGoogleUser(req, res)).rejects.toMatchObject({ statusCode: 403 });
    mocks.session.mockResolvedValueOnce({ user: { id: "u", verifiedGoogleEmail: "alice@example.com", verifiedGoogleAt: Date.now() } });
    await expect(requireVerifiedGoogleUser(req, res)).resolves.toEqual({ uid: "u", email: "alice@example.com" });
  });
});
