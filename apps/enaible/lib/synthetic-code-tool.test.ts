import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ reserve: vi.fn(), execute: vi.fn(), getSandbox: vi.fn() }));
vi.mock("eve/tools", () => ({ defineTool: (definition: unknown) => definition }));
vi.mock("../agent/sandbox", () => ({ environment: {} }));
vi.mock("./eve-access", () => ({ reserveEveCodeExecution: mocks.reserve }));
vi.mock("./synthetic-code-mode", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./synthetic-code-mode")>();
  return { ...actual, executeSyntheticCode: mocks.execute };
});
import tool from "../agent/tools/synthetic_code_mode";

const input = { amountsPence: [1, 2], code: "async (tools) => ({ totalPence: tools.sumPence(tools.readAmounts()) })" };
const principal = { authenticator: "enaible", principalType: "user", principalId: "user-a", attributes: { tenantId: "tenant-a" } };
const invoke = tool as unknown as { execute: (value: typeof input, ctx: object) => Promise<unknown> };
const context = (current: unknown) => ({ session: { auth: { current } }, getSandbox: mocks.getSandbox });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ENAIBLE_EVE_TENANT_DEMO", "true");
  vi.stubEnv("ENAIBLE_EVE_CODE_MODE_DEMO", "true");
  mocks.reserve.mockResolvedValue(undefined);
  mocks.getSandbox.mockResolvedValue("sandbox");
  mocks.execute.mockResolvedValue({ totalPence: 3 });
});
afterEach(() => vi.unstubAllEnvs());

describe("synthetic Code Mode tool access", () => {
  it("does not reserve or start a sandbox when disabled or identity is invalid", async () => {
    vi.stubEnv("ENAIBLE_EVE_CODE_MODE_DEMO", "false");
    await expect(invoke.execute(input, context(principal))).rejects.toThrow("disabled");
    vi.stubEnv("ENAIBLE_EVE_CODE_MODE_DEMO", "true");
    await expect(invoke.execute(input, context({ ...principal, authenticator: "localDev" }))).rejects.toThrow("authenticated");
    await expect(invoke.execute(input, context({ ...principal, attributes: { tenantId: "../other" } }))).rejects.toThrow("authenticated");
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.getSandbox).not.toHaveBeenCalled();
  });
  it("reserves against the authenticated tenant before opening the sandbox", async () => {
    await expect(invoke.execute(input, context(principal))).resolves.toEqual({ totalPence: 3 });
    expect(mocks.reserve).toHaveBeenCalledWith({ tenantId: "tenant-a", uid: "user-a" });
    expect(mocks.reserve.mock.invocationCallOrder[0]).toBeLessThan(mocks.getSandbox.mock.invocationCallOrder[0]);
    mocks.getSandbox.mockClear();
    mocks.reserve.mockRejectedValueOnce(new Error("quota"));
    await expect(invoke.execute(input, context(principal))).rejects.toThrow("quota");
    expect(mocks.getSandbox).not.toHaveBeenCalled();
  });
});
