import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Access = { tenantId: string; organisationName: string; status: string; canWrite: boolean; canManage: boolean; canSubscribe: boolean; canManageBilling: boolean; canUseAgent: boolean; canViewInvoicePilot: boolean };

export default function Marketplace() {
  const router = useRouter();
  const [access, setAccess] = useState<Access | null>(null);
  const [invoicePilot, setInvoicePilot] = useState<{ subscribed: boolean; canSubscribe: boolean } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/agents/subscription?agentId=workout-builder");
    if (response.status === 401) { await router.replace("/login"); return; }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load marketplace");
    setAccess(result);
    if (result.canViewInvoicePilot) {
      const invoiceResponse = await fetch("/api/invoice-agent/setup");
      const invoice = await invoiceResponse.json();
      if (!invoiceResponse.ok) throw new Error(invoice.error || "Could not check invoice availability");
      if (invoice.pilotAvailable) setInvoicePilot({ subscribed: invoice.subscribed, canSubscribe: invoice.canSubscribe });
    }
  }, [router]);
  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load marketplace")); }, [load]);
  async function billing(action: "checkout" | "portal") {
    if (!access) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/agents/subscription", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Expected-Organization": access.tenantId },
        body: JSON.stringify({ agentId: "workout-builder", action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not open billing");
      const destination = new URL(result.url);
      if (destination.protocol !== "https:" || !["checkout.stripe.com", "billing.stripe.com"].includes(destination.hostname)) {
        throw new Error("Invalid billing destination");
      }
      window.location.assign(destination.href);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not open billing"); setBusy(false); }
  }
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <div><h1 className="text-3xl font-semibold">Marketplace</h1>
      <p className="mt-2 text-sm text-muted-foreground">Find tools for your organisation. Only agents you have access to can be run.</p></div>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    <Card><CardHeader><CardTitle>Workout builder</CardTitle>
      <CardDescription>Create workout drafts for a person to review. £5 per month per organisation.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {!access ? <p className="text-sm text-muted-foreground">{error ? "Availability could not be checked." : "Checking access..."}</p> : <>
          <p className="text-sm">{access.canWrite ? `${access.organisationName} has access.` : `Not yet available to ${access.organisationName}.`}</p>
          <div className="flex flex-wrap gap-3">
            {access.canWrite && access.canUseAgent && <Link href="/workout-agent" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Open agent</Link>}
            {!access.canWrite && access.canManage && access.canSubscribe && <Button disabled={busy} onClick={() => void billing("checkout")}>Subscribe</Button>}
            {access.canManage && access.canManageBilling && <Button variant="outline" disabled={busy} onClick={() => void billing("portal")}>Manage billing</Button>}
          </div>
          {!access.canWrite && !access.canManage && <p className="text-sm text-muted-foreground">Ask your organisation owner about access.</p>}
          {access.canWrite && !access.canUseAgent && <p className="text-sm text-muted-foreground">Ask an organisation administrator if you need access to use it.</p>}
        </>}
      </CardContent>
    </Card>
    {invoicePilot && <Card><CardHeader><CardTitle>Invoice processing</CardTitle>
      <CardDescription>A free pilot for reviewing invoices, available only to the configured pilot organisation.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm">{invoicePilot.subscribed ? "Your organisation has access." : "Your organisation can activate this pilot."}</p>
        {invoicePilot.subscribed
          ? <Link href="/invoice-agent" className="text-sm font-medium text-primary">Open invoice processing</Link>
          : invoicePilot.canSubscribe
            ? <Link href="/invoice-setup" className="text-sm font-medium text-primary">Activate the free pilot</Link>
            : <p className="text-sm text-muted-foreground">Ask your organisation owner to activate it.</p>}
      </CardContent>
    </Card>}
  </main>;
}
