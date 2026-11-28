import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";
import { signTenantCookie } from "./tenant-cookie";

const mocks = vi.hoisted(() => ({ getServerSession: vi.fn(), collection: vi.fn(), doc: vi.fn(), tenantGet: vi.fn(), memberGet: vi.fn() }));
vi.mock("next-auth/next", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("./auth", () => ({ authOptions: {} }));
vi.mock("@pt/firebase/admin", () => ({ adminDb: { collection: mocks.collection } }));
import { requireTenantContext } from "./server-auth";

const secret = "test-secret-with-more-than-thirty-two-characters";
const request = () => ({
  headers: { cookie: `enaible_active_tenant=${encodeURIComponent(signTenantCookie("user-a", "tenant-a", secret))}` },
}) as NextApiRequest;

beforeEach(() => {
  vi.stubEnv("ENAIBLE_SESSION_SECRET", secret);
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({ user: { id: "user-a" } });
  mocks.collection.mockReturnValue({ doc: mocks.doc });
  mocks.doc.mockReturnValue({ get: mocks.tenantGet, collection: () => ({ doc: () => ({ get: mocks.memberGet }) }) });
  mocks.memberGet.mockResolvedValue({ exists: true, data: () => ({ tenantId: "tenant-a", userId: "user-a", role: "owner" }) });
});
afterEach(() => vi.unstubAllEnvs());

describe("tenant access", () => {
  it("uses the prefixed collection and accepts a valid membership", async () => {
    mocks.tenantGet.mockResolvedValue({ exists: true, get: (key: string) => ({ tenantId: "tenant-a", status: "active", name: "Gym" }[key]) });
    const context = await requireTenantContext(request(), {} as NextApiResponse);
    expect(context.tenantId).toBe("tenant-a");
    expect(mocks.collection).toHaveBeenCalledWith("enaible_tenants");
  });

  it("denies an archived tenant even with a valid signed cookie", async () => {
    mocks.tenantGet.mockResolvedValue({ exists: true, get: (key: string) => ({ tenantId: "tenant-a", status: "archived" }[key]) });
    await expect(requireTenantContext(request(), {} as NextApiResponse)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("denies membership from a different tenant", async () => {
    mocks.tenantGet.mockResolvedValue({ exists: true, get: (key: string) => ({ tenantId: "tenant-a", status: "active" }[key]) });
    mocks.memberGet.mockResolvedValue({ exists: true, data: () => ({ tenantId: "tenant-b", userId: "user-a", role: "owner" }) });
    await expect(requireTenantContext(request(), {} as NextApiResponse)).rejects.toMatchObject({ statusCode: 403 });
  });
});
