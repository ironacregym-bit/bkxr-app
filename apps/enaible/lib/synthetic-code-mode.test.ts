import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import type { RuntimeSandboxSession } from "eve/sandbox";
import type { VercelSandboxSession } from "eve/sandbox/vercel";
import { executeSyntheticCode, syntheticCodeInput } from "./synthetic-code-mode";

const input = {
  amountsPence: [1250, 340],
  code: "async (tools) => ({ totalPence: tools.sumPence(tools.readAmounts()) })",
};
function sandbox(result = '{"totalPence":1590}') {
  const output = new TextEncoder().encode(result);
  return {
    setNetworkPolicy: vi.fn().mockResolvedValue(undefined),
    writeTextFile: vi.fn().mockResolvedValue(undefined),
    run: vi.fn().mockResolvedValue({ exitCode: 0, stdout: "", stderr: "" }),
    readFile: vi.fn().mockResolvedValue(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(output); controller.close(); } })),
    delete: vi.fn().mockResolvedValue(undefined),
  };
}
const asSandbox = (value: ReturnType<typeof sandbox>) => value as unknown as RuntimeSandboxSession<VercelSandboxSession>;

describe("synthetic Code Mode", () => {
  it("only accepts bounded code and structured synthetic amounts", () => {
    expect(syntheticCodeInput.safeParse({ ...input, code: "x".repeat(2001) }).success).toBe(false);
    expect(syntheticCodeInput.safeParse({ ...input, tenantId: "tenant-b" }).success).toBe(false);
    expect(syntheticCodeInput.safeParse({ ...input, amountsPence: [-1] }).success).toBe(false);
  });
  it("denies network before executing, validates the answer and deletes the sandbox", async () => {
    const box = sandbox();
    await expect(executeSyntheticCode(input, asSandbox(box))).resolves.toEqual({ totalPence: 1590 });
    expect(box.setNetworkPolicy).toHaveBeenCalledWith("deny-all");
    expect(box.setNetworkPolicy.mock.invocationCallOrder[0]).toBeLessThan(box.run.mock.invocationCallOrder[0]);
    expect(box.writeTextFile).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining(input.code) }));
    expect(box.run.mock.calls[0][0].command).not.toContain(input.code);
    expect(box.delete).toHaveBeenCalledOnce();
  });
  it("builds a working wrapper for a trusted synthetic example", async () => {
    const box = sandbox();
    box.run.mockImplementation(async () => {
      const source = box.writeTextFile.mock.calls[0][0].content;
      const run = spawnSync(process.execPath, ["-e", source], { encoding: "utf8", timeout: 2000, env: { NODE_ENV: "test" } });
      if (run.error) throw run.error;
      const bytes = new TextEncoder().encode(run.stdout);
      box.readFile.mockResolvedValue(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } }));
      return { exitCode: run.status ?? 1, stdout: "", stderr: run.stderr };
    });
    await expect(executeSyntheticCode(input, asSandbox(box))).resolves.toEqual({ totalPence: 1590 });
  });
  it("rejects incorrect or oversized results and deletes the sandbox", async () => {
    const wrong = sandbox('{"totalPence":1}');
    await expect(executeSyntheticCode(input, asSandbox(wrong))).rejects.toThrow("invalid result");
    expect(wrong.delete).toHaveBeenCalledOnce();
    const large = sandbox("x".repeat(4097));
    await expect(executeSyntheticCode(input, asSandbox(large))).rejects.toThrow("too large");
    expect(large.delete).toHaveBeenCalledOnce();
  });
  it("does not execute when the network policy fails, and cleans up on timeout", async () => {
    const denied = sandbox();
    denied.setNetworkPolicy.mockRejectedValue(new Error("network policy failed"));
    await expect(executeSyntheticCode(input, asSandbox(denied))).rejects.toThrow("network policy failed");
    expect(denied.run).not.toHaveBeenCalled();
    expect(denied.delete).toHaveBeenCalledOnce();
    const timedOut = sandbox();
    timedOut.run.mockResolvedValue({ exitCode: 124, stdout: "", stderr: "" });
    await expect(executeSyntheticCode(input, asSandbox(timedOut))).rejects.toThrow("timed out");
    expect(timedOut.delete).toHaveBeenCalledOnce();
  });
  it("surfaces sandbox deletion failures", async () => {
    const box = sandbox();
    box.delete.mockRejectedValue(new Error("cleanup failed"));
    await expect(executeSyntheticCode(input, asSandbox(box))).rejects.toThrow("cleanup failed");
  });
});
