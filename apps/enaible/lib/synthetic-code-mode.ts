import type { RuntimeSandboxSession } from "eve/sandbox";
import type { VercelSandboxSession } from "eve/sandbox/vercel";
import { z } from "zod";
import { sumAmountsInput } from "../agent/tools/sum_amounts";

export const syntheticCodeInput = sumAmountsInput.extend({
  code: z.string().min(1).max(2000),
}).strict();
export const syntheticCodeOutput = z.object({ totalPence: z.number().int().min(0).max(10_000_000_000) }).strict();
type Input = z.infer<typeof syntheticCodeInput>;

async function readBounded(stream: ReadableStream<Uint8Array> | null) {
  if (!stream) throw new Error("Synthetic Code Mode did not produce a result.");
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4096) {
        await reader.cancel();
        throw new Error("Synthetic Code Mode result is too large.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks).toString("utf8");
}

export async function executeSyntheticCode(input: Input, sandbox: RuntimeSandboxSession<VercelSandboxSession>) {
  try {
    const parsed = syntheticCodeInput.parse(input);
    await sandbox.setNetworkPolicy("deny-all");
    // The model's source is written to the isolated sandbox, never interpolated into a host command.
    const source = `
"use strict";
const amounts = Object.freeze(${JSON.stringify(parsed.amountsPence)});
const tools = Object.freeze({
  readAmounts: () => [...amounts],
  sumPence: (values) => values.reduce((total, value) => total + value, 0)
});
const run = (${parsed.code});
Promise.resolve().then(() => run(tools)).then((result) => process.stdout.write(JSON.stringify(result)));
`;
    await sandbox.writeTextFile({ path: "synthetic-code.js", content: source });
    const result = await sandbox.run({
      command: "ulimit -f 128; timeout -k 1s 5s node --max-old-space-size=64 synthetic-code.js > synthetic-result.json 2>/dev/null",
    });
    if (result.exitCode !== 0) throw new Error("Synthetic Code Mode execution failed or timed out.");
    const output = syntheticCodeOutput.safeParse(JSON.parse(await readBounded(await sandbox.readFile({ path: "synthetic-result.json" }))));
    // A sandbox result is untrusted even when the code completed successfully.
    if (!output.success || output.data.totalPence !== parsed.amountsPence.reduce((total, amount) => total + amount, 0)) {
      throw new Error("Synthetic Code Mode returned an invalid result.");
    }
    return output.data;
  } finally {
    await sandbox.delete();
  }
}
