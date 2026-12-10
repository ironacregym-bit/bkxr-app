import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function AgentAccess() {
  const [active, setActive] = useState<boolean | null>(null);
  const [organisation, setOrganisation] = useState<{ tenantId: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/agents/grant?agentId=workout-builder").then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load access");
      setActive(result.active);
      setOrganisation({ tenantId: result.tenantId, name: result.organisationName });
    }).catch((e) => setError(e instanceof Error ? e.message : "Could not load access"));
  }, []);
  async function change(next: boolean) {
    if (!organisation) return;
    if (!next && !window.confirm("Remove the administrator grant? A paid subscription may still provide access.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/agents/grant", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Expected-Organization": organisation.tenantId },
        body: JSON.stringify({ agentId: "workout-builder", active: next }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not change access");
      setActive(result.active);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not change access"); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <h1 className="text-3xl font-semibold">Manage agent access</h1>
    <p className="text-sm text-muted-foreground">Grants apply only to the selected organisation. You must be a platform administrator and a manager of that organisation.</p>
    {organisation && <p className="text-sm">Selected organisation: <strong>{organisation.name}</strong></p>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {active !== null && <Card><CardHeader><CardTitle>Workout builder</CardTitle>
      <CardDescription>{active ? "Administrator access is granted." : "No administrator grant is active."}</CardDescription></CardHeader>
      <CardContent><Button disabled={busy} variant={active ? "outline" : "default"} onClick={() => void change(!active)}>{active ? "Remove grant" : "Grant access"}</Button>
        <p className="mt-3 text-xs text-muted-foreground">Removing a grant does not cancel a paid subscription.</p>
      </CardContent></Card>}
  </main>;
}
