import { describe, expect, it } from "vitest";
import ts from "typescript";
import { generateAgentTemplate } from "./agent-template";

const draft = { name: "Invoice helper", description: "Review invoices", instructions: "Summarise the provided synthetic values." };

describe("Eve agent templates", () => {
  it("generates valid, deterministic Eve files with a closed channel and no default tools", () => {
    const files = generateAgentTemplate(draft);
    expect(generateAgentTemplate(draft)).toEqual(files);
    expect(files.map((file) => file.path)).toEqual(["agent/agent.ts", "agent/instructions.md", "agent/channels/eve.ts"]);
    expect(files[0].content).toContain("defaultTools: false");
    expect(files[2].content).toContain("auth: []");
    for (const file of [files[0], files[2]]) {
      const output = ts.transpileModule(file.content, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
        reportDiagnostics: true,
      });
      expect(output.diagnostics).toEqual([]);
    }
    expect(files[1].content).toContain(draft.instructions);
  });
  it("keeps untrusted draft text out of executable source", () => {
    const marker = '*/\nthrow new Error("not code");\n//';
    const files = generateAgentTemplate({ name: marker, description: marker, instructions: marker });
    expect(files[0].content).not.toContain(marker);
    expect(files[2].content).not.toContain(marker);
    expect(files[1].content).toContain(marker);
  });
  it("rejects incomplete or oversized drafts", () => {
    expect(() => generateAgentTemplate({ ...draft, instructions: " " })).toThrow();
    expect(() => generateAgentTemplate({ ...draft, name: "x".repeat(81) })).toThrow();
  });
});
