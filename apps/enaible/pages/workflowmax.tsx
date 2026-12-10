import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Connection = { status: string; accountId?: string };

export default function WorkflowMaxSettings() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [replace, setReplace] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/workflowmax/connection");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load WorkflowMax connection.");
    setConnection(data);
    setAccountId(data.accountId || "");
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load WorkflowMax connection."));
    const result = new URLSearchParams(window.location.search).get("result");
    if (result === "connected") setNotice("WorkflowMax connected.");
    if (result === "failed") setError("Connection failed. Check the account ID and configuration, then try again.");
    if (result) window.history.replaceState(null, "", "/workflowmax");
  }, [load]);

  async function connect(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/workflowmax/connection", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not start connection.");
      const destination = new URL(data.authorizationUrl);
      if (destination.origin !== "https://oauth.workflowmax.com" || destination.pathname !== "/oauth/authorize") {
        throw new Error("Invalid WorkflowMax authorization URL.");
      }
      window.location.assign(destination.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start connection.");
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect WorkflowMax? Previously stored secret versions remain in Google Secret Manager; revoke provider access separately.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/workflowmax/connection", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not disconnect.");
      await load();
      setNotice("Disconnected from EnAIble. Revoke provider access and remove retained secret versions separately.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not disconnect."); }
    finally { setBusy(false); }
  }

  const active = connection && connection.status !== "disconnected";
  return <main className="mx-auto max-w-2xl space-y-5 p-6">
    <Link href="/organization-settings" className="text-sm text-primary">Back to organisation settings</Link>
    <h1 className="text-3xl font-semibold">WorkflowMax</h1>
    <p className="text-sm text-muted-foreground">Connect one WorkflowMax by BlueRock organisation. Only organisation owners and administrators can manage or read this connection.</p>
    <p className="text-sm">Status: {connection?.status.replaceAll("_", " ") || "loading"}</p>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    {connection && <form onSubmit={connect} className="space-y-3">
      <label className="block text-sm" htmlFor="workflowmax-account">WorkflowMax organisation account ID (UUID)</label>
      <Input id="workflowmax-account" value={accountId} onChange={(event) => setAccountId(event.target.value)} required maxLength={36} />
      {active && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
        <span>Replace the existing connection. Reads stop until the new connection succeeds.</span>
      </label>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || Boolean(active && !replace)}>{busy ? "Connecting..." : active ? "Reconnect WorkflowMax" : "Connect WorkflowMax"}</Button>
        {active && <Button type="button" variant="outline" disabled={busy} onClick={() => void disconnect()}>Disconnect</Button>}
      </div>
    </form>}
    <p className="text-sm text-muted-foreground">Reads are available through the organisation MCP connection. Writes and unattended automation access are not available yet. Never paste tokens or secrets into chat.</p>
  </main>;
}
