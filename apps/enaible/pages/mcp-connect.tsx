// Let a signed-in manager issue a short-lived local MCP connection token.
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function McpConnect() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [workflowMaxRead, setWorkflowMaxRead] = useState(false);
  async function connect() {
    setBusy(true); setError(""); setToken("");
    try {
      const response = await fetch("/api/mcp/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workflowMaxRead }) });
      const result = await response.json();
      if (!response.ok || typeof result.token !== "string") throw new Error(result.error || "Could not create connection.");
      setToken(result.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create connection.");
    } finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-2xl space-y-4 p-6">
    <Link href="/organization-settings" className="text-sm text-primary">Back to organisation settings</Link>
    <h1 className="text-3xl font-semibold">Connect Copilot</h1>
    <p className="text-sm text-muted-foreground">Sign in and select an organisation first. Create a connection token, then paste it into VS Code&apos;s password prompt, not chat. It expires after 15 minutes. Keep it private.</p>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={workflowMaxRead} onChange={(event) => setWorkflowMaxRead(event.target.checked)} /><span>Also allow this token to read the connected WorkflowMax organisation, including financial and personal information.</span></label>
    <Button type="button" disabled={busy} onClick={() => void connect()}>{busy ? "Creating..." : "Create connection token"}</Button>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {token && <label className="block text-sm" htmlFor="mcp-token">Connection token<Input id="mcp-token" type="password" readOnly value={token} onFocus={(event) => event.currentTarget.select()} /></label>}
  </main>;
}
