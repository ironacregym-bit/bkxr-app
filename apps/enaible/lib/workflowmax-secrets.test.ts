import { beforeEach, afterEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ create: vi.fn(), add: vi.fn(), access: vi.fn(), close: vi.fn() }));
vi.mock("@google-cloud/secret-manager", () => ({
  SecretManagerServiceClient: class {
    createSecret = fake.create;
    addSecretVersion = fake.add;
    accessSecretVersion = fake.access;
    close = fake.close;
  },
}));
import { readWorkflowMaxSecret, writeWorkflowMaxSecret } from "./workflowmax-secrets";

const accountId = "00000000-0000-4000-8000-000000000123";
const secret = { tenantId: "tenant-a", accountId, accessToken: "access-secret", refreshToken: "refresh-secret" };
let version: string;
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("WORKFLOWMAX_SECRET_PROJECT_ID", "example-project");
  vi.stubEnv("GOOGLE_CLIENT_EMAIL", ""); vi.stubEnv("GOOGLE_PRIVATE_KEY", "");
  vi.stubEnv("FIREBASE_CLIENT_EMAIL", ""); vi.stubEnv("FIREBASE_PRIVATE_KEY", "");
  fake.create.mockResolvedValue([]);
  fake.add.mockImplementation(async ({ parent }) => { version = `${parent}/versions/1`; return [{ name: version }]; });
  fake.access.mockImplementation(async () => [{ payload: { data: Buffer.from(JSON.stringify(secret)) } }]);
  fake.close.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

it("stores tenant-bound tokens in a named secret version and rejects cross-tenant references", async () => {
  const result = await writeWorkflowMaxSecret(secret);
  expect(result).not.toContain("tenant-a");
  expect(result).not.toContain("refresh-secret");
  expect((await readWorkflowMaxSecret("tenant-a", result)).refreshToken).toBe("refresh-secret");
  await expect(readWorkflowMaxSecret("tenant-b", result)).rejects.toThrow("Invalid WorkflowMax secret reference");
  expect(fake.access).toHaveBeenCalledTimes(1);
});

it("checks stored tenant identity and fails closed on unexpected secret creation errors", async () => {
  await writeWorkflowMaxSecret(secret);
  fake.access.mockResolvedValueOnce([{ payload: { data: Buffer.from(JSON.stringify({ ...secret, tenantId: "tenant-b" })) } }]);
  await expect(readWorkflowMaxSecret("tenant-a", version)).rejects.toThrow("tenant mismatch");
  fake.create.mockRejectedValueOnce({ code: 7 });
  await expect(writeWorkflowMaxSecret(secret)).rejects.toMatchObject({ code: 7 });
  expect(fake.add).toHaveBeenCalledTimes(1);
  fake.create.mockRejectedValueOnce({ code: 6 });
  await expect(writeWorkflowMaxSecret(secret)).resolves.toContain("/versions/1");
});
