import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { InvoiceSetup } from "@/lib/invoice-setup";

type SetupState = { subscribed: boolean; setup: InvoiceSetup | null; canSubscribe: boolean; organisationName: string };

export default function InvoiceSetupPage() {
  const router = useRouter();
  const [state, setState] = useState<SetupState | null>(null);
  const [form, setForm] = useState<InvoiceSetup>({ companyName: "", defaultCurrency: "GBP", referenceLabel: "Invoice reference" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/invoice-agent/setup");
    if (response.status === 401) { await router.replace("/login"); return; }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load agent setup.");
    setState(result);
    setForm(result.setup ?? { companyName: result.organisationName, defaultCurrency: "GBP", referenceLabel: "Invoice reference" });
  }, [router]);

  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load agent setup.")); }, [load]);

  async function submit(action: { action: "subscribe" } | { action: "setup"; setup: InvoiceSetup }) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/invoice-agent/setup", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save agent setup.");
      setState(result);
      setNotice(action.action === "subscribe" ? "Free subscription activated. Complete setup below." : "Agent setup saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save agent setup.");
    } finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void submit({ action: "setup", setup: form });
  }

  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <div><h1 className="text-3xl font-semibold">Invoice processing agent</h1>
      <p className="mt-2 text-sm text-muted-foreground">Subscribe and configure this agent for your organisation. Subscription is free during the MVP.</p></div>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    {!state && !error && <p className="text-sm text-muted-foreground">Loading agent setup...</p>}
    {state && <Card>
      <CardHeader><CardTitle>{state.subscribed ? "Free subscription active" : "Subscribe to invoice processing"}</CardTitle>
        <CardDescription>Subscription and setup do not yet enable invoice processing for additional organisations. The existing single-organisation pilot remains in place while Eve security and retention are assessed.</CardDescription></CardHeader>
      <CardContent className="space-y-5">
        {!state.subscribed ? state.canSubscribe
          ? <Button disabled={busy} onClick={() => void submit({ action: "subscribe" })}>Activate free subscription</Button>
          : <p className="text-sm">Ask an organisation owner to activate the subscription.</p>
          : <form onSubmit={save} className="space-y-4">
            <label className="block text-sm" htmlFor="company">Company name<Input id="company" maxLength={80} required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} /></label>
            <label className="block text-sm" htmlFor="currency">Default currency<select id="currency" className="mt-1 block w-full rounded-md border border-input bg-background p-2" value={form.defaultCurrency} onChange={(e) => setForm({ ...form, defaultCurrency: e.target.value as InvoiceSetup["defaultCurrency"] })}><option>GBP</option><option>EUR</option><option>USD</option></select></label>
            <label className="block text-sm" htmlFor="reference">Invoice reference field label<Input id="reference" maxLength={50} required value={form.referenceLabel} onChange={(e) => setForm({ ...form, referenceLabel: e.target.value })} /></label>
            <p className="text-sm text-muted-foreground">Drafts always require a separate human approval. Company name and field label are display preferences; they do not change validation or export columns.</p>
            <Button disabled={busy} type="submit">Save setup</Button>
          </form>}
        <Link href="/invoice-agent" className="block text-sm text-primary">Open invoice pilot</Link>
      </CardContent>
    </Card>}
  </main>;
}
