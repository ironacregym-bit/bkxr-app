import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Connection = { status: string; accountId?: string };

export default function WorkflowMaxSettings() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [replace, setReplace] = useState(false);
  const [step, setStep] = useState(1);
  const [setupStep, setSetupStep] = useState(1);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/workflowmax/connection");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load WorkflowMax connection.");
    setConnection(data);
    setAccountId(data.accountId || "");
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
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
  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href="/organization-settings" className="text-sm text-primary">Back to organisation settings</Link>
    <div><h1 className="text-3xl font-semibold">Connect WorkflowMax</h1>
    <p className="mt-2 text-sm text-muted-foreground">Connect your organisation in a few steps. An owner or administrator can manage this connection.</p></div>
    <p className="text-sm">Connection status: <strong>{connection?.status.replaceAll("_", " ") || "loading"}</strong></p>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    <Card>
      <CardHeader><CardDescription>Step {step} of 3</CardDescription>
        <CardTitle>{step === 1 ? "Before you start" : step === 2 ? "Find your account ID" : "Authorise the connection"}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {step === 1 && <>
          <p className="text-sm">You’ll need access to your WorkflowMax account and permission to authorise third-party access. EnAIble must also be configured by its platform administrator.</p>
          <p className="text-sm text-muted-foreground">This connection currently lets authorised people read data. It cannot change WorkflowMax data or run unattended automations.</p>
        </>}
        {step === 2 && <>
          <p className="text-sm">Sign in to WorkflowMax and find your account ID in the address bar. It looks like a long code with letters, numbers and hyphens.</p>
          <a className="text-sm font-medium text-primary" href="https://support.workflowmax.com/hc/en-us/articles/24773489248665-About-your-account" target="_blank" rel="noreferrer">Where to find your account ID ↗</a>
        </>}
        {step === 3 && connection && <form id="workflowmax-connect" onSubmit={connect} className="space-y-4">
          <p className="text-sm">Enter your account ID. We’ll take you to WorkflowMax to approve access, then bring you back here.</p>
          <label className="block text-sm font-medium" htmlFor="workflowmax-account">WorkflowMax account ID</label>
          <Input id="workflowmax-account" value={accountId} onChange={(event) => setAccountId(event.target.value)} required maxLength={36} autoComplete="off" />
          {active && <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
            <span>Replace the existing connection. Reads stop until the new connection succeeds.</span>
          </label>}
          <Button type="submit" disabled={busy || Boolean(active && !replace)}>{busy ? "Connecting..." : active ? "Reconnect WorkflowMax" : "Continue to WorkflowMax"}</Button>
        </form>}
        <div className="flex flex-wrap gap-3 border-t border-border pt-4">
          {step > 1 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
          {step < 3 && <Button type="button" onClick={() => setStep(step + 1)}>Continue</Button>}
          {active && <Button type="button" variant="outline" disabled={busy} onClick={() => void disconnect()}>Disconnect</Button>}
        </div>
      </CardContent>
    </Card>
    <details className="rounded-lg border border-border p-4 text-sm">
      <summary className="cursor-pointer font-medium">Platform administrator: first-time setup</summary>
      <div className="mt-4 space-y-4">
        <p className="text-muted-foreground">One-time platform setup · Step {setupStep} of 4</p>
        {setupStep === 1 && <div className="space-y-2">
          <h2 className="font-semibold">Register EnAIble with WorkflowMax</h2>
          <p>Sign in to the <a className="text-primary underline" href="https://developer.workflowmax.com" target="_blank" rel="noreferrer">WorkflowMax developer portal</a> and register an application for EnAIble. Use this exact redirect URI for the site you are using:</p>
          <code className="block break-all rounded bg-muted p-3">{origin || "https://YOUR-ENAIBLE-DOMAIN"}/api/workflowmax/callback</code>
          <p>Keep its client ID and secret private. Never enter them in chat or source code.</p>
        </div>}
        {setupStep === 2 && <div className="space-y-2">
          <h2 className="font-semibold">Prepare secure storage</h2>
          <p>Enable Google Secret Manager in a dedicated Google Cloud project. Grant the EnAIble service account these permissions:</p>
          <ul className="list-disc space-y-1 pl-5"><li><code>secretmanager.secrets.create</code></li><li><code>secretmanager.versions.add</code></li><li><code>secretmanager.versions.access</code></li></ul>
          <p>Project-wide access covers every secret in that project. Reuse the existing EnAIble service identity where possible; avoid creating another key.</p>
        </div>}
        {setupStep === 3 && <div className="space-y-2">
          <h2 className="font-semibold">Configure your deployment</h2>
          <p>In the EnAIble Vercel project’s environment variables, set these for the environment you are deploying:</p>
          <ul className="list-disc space-y-1 pl-5"><li><code>WORKFLOWMAX_CLIENT_ID</code> and <code>WORKFLOWMAX_CLIENT_SECRET</code> from WorkflowMax</li><li><code>WORKFLOWMAX_SECRET_PROJECT_ID</code> for the Google Cloud project</li><li><code>ENAIBLE_URL</code> set to the exact HTTPS site origin, without a trailing slash</li></ul>
          <p>Save the variables and redeploy. They are configured in Vercel, not stored by this guide.</p>
        </div>}
        {setupStep === 4 && <div className="space-y-2">
          <h2 className="font-semibold">Connect your organisation</h2>
          <p>Return to the three steps above, enter your WorkflowMax account ID and approve access in WorkflowMax. The live connection has not yet been verified; start with non-sensitive data.</p>
          <p>Disconnecting here does not revoke the provider grant or delete retained secret versions; those require separate cleanup.</p>
        </div>}
        <div className="flex gap-3">
          {setupStep > 1 && <Button type="button" variant="outline" onClick={() => setSetupStep(setupStep - 1)}>Back</Button>}
          {setupStep < 4 && <Button type="button" onClick={() => setSetupStep(setupStep + 1)}>Next setup step</Button>}
        </div>
      </div>
    </details>
  </main>;
}
