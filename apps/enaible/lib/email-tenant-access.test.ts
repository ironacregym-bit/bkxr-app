import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest } from "next";
import { createEmailApiKey } from "./email-api-key";

const mocks = vi.hoisted(() => ({ collection: vi.fn(), tenantGet: vi.fn(), keyGet: vi.fn() }));
vi.mock("./server-auth", () => ({
  adminDb: { collection: mocks.collection },
  ApiError: class ApiError extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
}));
import { requireEmailApiCredential } from "./email-api";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.collection.mockReturnValue({ doc: () => ({
    get: mocks.tenantGet,
    collection: () => ({ doc: () => ({ get: mocks.keyGet }) }),
  }) });
});

describe("email key tenant access", () => {
  it("denies a valid key when its organisation is archived", async () => {
    const key = createEmailApiKey("tenant-a");
    mocks.keyGet.mockResolvedValue({
      exists: true,
      data: () => ({
        tenantId: "tenant-a", keyId: key.keyId, secretHash: key.secretHash,
        scope: "email:send", name: "Automation", allowedRecipientDomains: ["example.com"],
      }),
    });
    mocks.tenantGet.mockResolvedValue({
      exists: true,
      get: (field: string) => ({ tenantId: "tenant-a", status: "archived" }[field]),
    });
    await expect(requireEmailApiCredential({
      headers: { authorization: `Bearer ${key.token}` },
    } as NextApiRequest)).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.collection).toHaveBeenCalledWith("enaible_tenants");
  });
});
