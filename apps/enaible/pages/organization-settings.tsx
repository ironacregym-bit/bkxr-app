import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Organization = { tenantId: string; name: string; role: string };

export default function OrganizationSettings() {
  const router = useRouter();
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/organizations/active");
    if (response.status === 401) { await router.replace("/login"); return; }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Select an organisation on the dashboard");
    setOrganization(result.organization);
    setName(result.organization.name);
  }, [router]);

  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load organisation")); }, [load]);

  async function rename(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/organizations/manage", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not rename organisation");
      await load();
      setNotice("Organisation name updated.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not rename organisation"); }
    finally { setBusy(false); }
  }

  async function archive(event: FormEvent) {
    event.preventDefault();
    if (confirm !== organization?.name) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/organizations/manage", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "archive" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not archive organisation");
      await router.push("/");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not archive organisation"); setBusy(false); }
  }

  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <h1 className="text-3xl font-semibold">Organisation settings</h1>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    {organization && <>
      <Card><CardHeader><CardTitle>Organisation details</CardTitle><CardDescription>Your role: {organization.role.replace("_", " ")}. Select another organisation on the dashboard to manage it.</CardDescription></CardHeader>
        <CardContent><form onSubmit={rename} className="space-y-3">
          <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">Organisation ID</summary><code className="mt-2 block break-all">{organization.tenantId}</code></details>
          <label className="block text-sm" htmlFor="organization-name">Name</label>
          <Input id="organization-name" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={80} required disabled={!["owner", "administrator"].includes(organization.role)} />
          {["owner", "administrator"].includes(organization.role) && <Button disabled={busy} type="submit">Save changes</Button>}
        </form></CardContent>
      </Card>
      {["owner", "administrator"].includes(organization.role) && <Card>
        <CardHeader><CardTitle>Members and access</CardTitle><CardDescription>Invite people and manage non-owner roles.</CardDescription></CardHeader>
        <CardContent className="flex flex-wrap gap-4">
          <Link href="/organization-members" className="text-sm font-medium text-primary">Manage members</Link>
          <Link href="/mcp-connect" className="text-sm font-medium text-primary">Connect Copilot</Link>
          <Link href="/workflowmax" className="text-sm font-medium text-primary">Connect WorkflowMax</Link>
        </CardContent>
      </Card>}
      {organization.role === "owner" && <Card><CardHeader><CardTitle>Archive organisation</CardTitle><CardDescription>Blocks organisation access and email API keys; data is retained. Recovery is not yet available in the app. Subscription records must be resolved first.</CardDescription></CardHeader>
        <CardContent><form onSubmit={archive} className="space-y-3">
          <label className="block text-sm" htmlFor="archive-confirm">Type {organization.name} to confirm</label>
          <Input id="archive-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          <Button type="submit" variant="outline" disabled={busy || confirm !== organization.name}>Archive organisation</Button>
        </form></CardContent>
      </Card>}
    </>}
  </main>;
}
