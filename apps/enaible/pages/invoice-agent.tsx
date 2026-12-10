import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { invoiceCsv } from "@/lib/invoice-export";
import { formatAmount, parseAmount, type Invoice } from "@/lib/invoice-schemas";
import type { InvoiceFile } from "@/lib/invoice-file";
import type { InvoiceSuggestionField, InvoiceSuggestions } from "@/lib/invoice-extraction-schemas";
import type { InvoiceSetup } from "@/lib/invoice-setup";

type Form = { driver: string; reference: string; date: string; currency: "" | "GBP" | "EUR" | "USD"; amount: string; details: string };
const emptyForm = (): Form => ({ driver: "", reference: "", date: "", currency: "", amount: "", details: "" });
const fields = ["driver", "reference", "date", "currency", "amount", "details"] as const;
type Field = typeof fields[number];

function extractionText(file: InvoiceFile, row: number) {
  return file.kind === "text"
    ? file.text
    : file.headers.map((header, index) => `${header}: ${file.rows[row]?.[index] || ""}`).join("\n");
}

async function request(method = "GET", body?: unknown) {
  const response = await fetch("/api/invoice-agent/invoices", {
    method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "Request failed.");
  return value;
}

export default function InvoiceAgentPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [setup, setSetup] = useState<InvoiceSetup | null>(null);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [aiResult, setAiResult] = useState<{ suggestions: InvoiceSuggestions; omitted: InvoiceSuggestionField[] } | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [editingRevision, setEditingRevision] = useState<number | null>(null);
  const [file, setFile] = useState<InvoiceFile | null>(null);
  const [aiSource, setAiSource] = useState("");
  const [row, setRow] = useState(0);
  const [mapping, setMapping] = useState<Partial<Record<Field, number>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileVersion = useRef(0);
  const setupInitialized = useRef(false);

  const load = useCallback(async () => {
    const active = await fetch("/api/organizations/active");
    if (active.status === 401) { await router.replace("/login"); return; }
    if (!active.ok) { const result = await active.json(); throw new Error(result.error || "Select an organisation."); }
    const setupResponse = await fetch("/api/invoice-agent/setup");
    const setupResult = await setupResponse.json();
    if (!setupResponse.ok) throw new Error(setupResult.error || "Could not load invoice setup.");
    setSubscribed(setupResult.subscribed);
    if (!setupResult.subscribed) return;
    const data = await request();
    setSetup(setupResult.setup);
    if (!setupInitialized.current) {
      setupInitialized.current = true;
      if (setupResult.setup) setForm((current) => ({ ...current, currency: current.currency || setupResult.setup.defaultCurrency }));
    }
    setInvoices(data.invoices);
    setCanWrite(data.canWrite);
    setAiAvailable(data.aiAvailable);
  }, [router]);
  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load invoices.")); }, [load]);

  async function perform(action: () => Promise<void>, success: string) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); await load(); setNotice(success); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  }

  async function openFile(input: File | undefined) {
    const version = ++fileVersion.current;
    setFile(null); setAiSource(""); setMapping({}); setRow(0); setAiResult(null); setError("");
    if (!input) return;
    setBusy(true);
    try {
      const { readInvoiceFile } = await import("@/lib/invoice-file");
      const result = await readInvoiceFile(input);
      if (version === fileVersion.current) { setFile(result); setAiSource(extractionText(result, 0)); }
    } catch (e) {
      if (version === fileVersion.current) setError(e instanceof Error ? e.message : "Could not read the file.");
    } finally { if (version === fileVersion.current) setBusy(false); }
  }

  function applyMapping() {
    if (!file || file.kind !== "table") return;
    const selected = file.rows[row];
    if (!selected) return;
    const value = (field: Field) => mapping[field] === undefined ? "" : selected[mapping[field]!] || "";
    const currency = value("currency").toUpperCase();
    if (currency && !["GBP", "EUR", "USD"].includes(currency)) { setError("Mapped currency must be GBP, EUR or USD."); return; }
    setForm({ driver: value("driver"), reference: value("reference"), date: value("date"), amount: value("amount"), currency: (currency || setup?.defaultCurrency || "") as Form["currency"], details: value("details") });
    setEditing(null); setEditingRevision(null); setError("");
    setNotice("Row copied into the review form. Check and correct every field before saving.");
  }

  async function extract() {
    if (!file) return;
    const text = aiSource;
    if (!text.trim() || text.length > 20000) { setError("Enter no more than 20,000 characters of source text."); return; }
    if (!window.confirm("Send the selected invoice text, including any personal data in it, to Google Gemini for suggestions? Review it before saving. Google may retain or process this data under its applicable terms.")) return;
    setBusy(true); setError(""); setNotice(""); setAiResult(null);
    try {
      const response = await fetch("/api/invoice-agent/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, confirmSendToGoogle: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not extract invoice suggestions.");
      setAiResult(result);
      setNotice("Review the suggestions and their source text. No invoice has been saved or approved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not extract invoice suggestions.");
    } finally { setBusy(false); }
  }

  function applySuggestions(suggestions: InvoiceSuggestions) {
    if (editing && !window.confirm("Replace the current edit with a new invoice review? Your unsaved edits will be lost.")) return;
    const currency = suggestions.currency?.value || "";
    if (currency && !["GBP", "EUR", "USD"].includes(currency)) { setError("Invalid suggested currency."); return; }
    setForm({
      driver: suggestions.driver?.value || "",
      reference: suggestions.reference?.value || "",
      date: suggestions.date?.value || "",
      currency: (currency || setup?.defaultCurrency || "") as Form["currency"],
      amount: suggestions.amount?.value || "",
      details: suggestions.details?.value || "",
    });
    setEditing(null); setEditingRevision(null);
    setNotice("Suggestions copied into a new review. Check every field against the original before saving.");
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      const invoice = { driver: form.driver, reference: form.reference, date: form.date, currency: form.currency, amountMinor: parseAmount(form.amount), details: form.details };
      await request(editing ? "PATCH" : "POST", editing ? { id: editing, revision: editingRevision, invoice } : { invoice });
      setForm({ ...emptyForm(), currency: setup?.defaultCurrency || "" }); setEditing(null); setEditingRevision(null);
    }, "Draft saved. Review it before approval.");
  }

  function edit(invoice: Invoice) {
    setEditing(invoice.id);
    setEditingRevision(invoice.revision);
    setForm({ driver: invoice.driver, reference: invoice.reference, date: invoice.date, currency: invoice.currency, amount: formatAmount(invoice.amountMinor), details: invoice.details });
    setNotice("Editing draft. Save your changes before approving."); setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function download() {
    const blob = new Blob([invoiceCsv(invoices)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "approved-invoices.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!subscribed) return <main className="mx-auto max-w-3xl space-y-4 p-6">
    <Link href="/marketplace" className="text-sm text-primary">Back to marketplace</Link>
    <h1 className="text-3xl font-semibold">Invoice processing</h1>
    {error ? <p role="alert" className="text-sm text-red-500">{error}</p>
      : <p className="text-sm text-muted-foreground">{subscribed === null ? "Checking access..." : "Your organisation needs access to use this agent."}</p>}
  </main>;

  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const weekStart = today - ((now.getUTCDay() + 6) % 7) * 86400000;
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const submitted = (start: number) => invoices.filter((invoice) => { const time = Date.parse(invoice.createdAt); return time >= start && time < today + 86400000; });
  const week = submitted(weekStart);
  const month = submitted(monthStart);
  const approved = invoices.filter((invoice) => invoice.status === "approved");
  const monthlyTotals = (["GBP", "EUR", "USD"] as const).map((currency) => ({
    currency,
    amount: month.filter((invoice) => invoice.status === "approved" && invoice.currency === currency).reduce((sum, invoice) => sum + invoice.amountMinor, 0),
  })).filter((total) => total.amount > 0);

  return <main className="mx-auto max-w-5xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <Link href="/invoice-setup" className="block text-sm text-primary">Subscription and agent setup</Link>
    <h1 className="text-3xl font-semibold">Invoice processing agent</h1>
    {setup && <p className="text-sm text-muted-foreground">Configured for {setup.companyName}</p>}
    <p className="text-sm text-muted-foreground">Owner/admin pilot. Files are read in your browser; only the details you save go to your organisation’s database. Optional AI extraction sends selected text to Google Gemini only after confirmation. Review every field; nothing is sent to a company automatically.</p>
    {!canWrite && <p className="text-sm">Read-only: writing is available only to the configured pilot organisation. You may still delete records.</p>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    <div className="grid gap-3 sm:grid-cols-3">
      <Card><CardHeader><CardTitle>Submitted this week</CardTitle><CardDescription>Monday–Sunday, UTC</CardDescription></CardHeader><CardContent>{week.length} invoices · {new Set(week.map((invoice) => invoice.driver.toLowerCase())).size} drivers</CardContent></Card>
      <Card><CardHeader><CardTitle>Submitted this month</CardTitle><CardDescription>Calendar month, UTC</CardDescription></CardHeader><CardContent>{month.length} invoices · {new Set(month.map((invoice) => invoice.driver.toLowerCase())).size} drivers</CardContent></Card>
      <Card><CardHeader><CardTitle>Awaiting approval</CardTitle><CardDescription>Drafts to review</CardDescription></CardHeader><CardContent>{invoices.length - approved.length}</CardContent></Card>
    </div>
    <p className="text-sm">Approved totals for invoices submitted this month: {monthlyTotals.length ? monthlyTotals.map((total) => `${total.currency} ${formatAmount(total.amount)}`).join(" · ") : "none"}</p>
    <Card><CardHeader><CardTitle>Read a source file</CardTitle><CardDescription>CSV or a single-sheet XLSX: choose columns and one row at a time. Text-based PDFs: copy the relevant values from the extracted text. Scans are not supported.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        <input aria-label="Invoice source file" type="file" accept=".csv,.xlsx,.pdf" disabled={busy || !canWrite} onChange={(e) => void openFile(e.target.files?.[0])} />
        {file?.kind === "text" && <label className="block text-sm">Extracted PDF text<textarea readOnly value={file.text} className="mt-2 min-h-48 w-full rounded-md border p-3" /></label>}
        {file?.kind === "table" && <>
          <label className="block text-sm">Source row <select className="ml-2 rounded border p-2" value={row} disabled={busy} onChange={(e) => { const selected = Number(e.target.value); setRow(selected); setAiSource(extractionText(file, selected)); setAiResult(null); }}>{file.rows.map((_, index) => <option key={index} value={index}>Row {index + 2}</option>)}</select></label>
          <div className="max-h-40 overflow-auto rounded border p-3 text-sm">{file.headers.map((header, index) => <p key={index}><strong>{header}:</strong> {file.rows[row]?.[index]}</p>)}</div>
          <div className="grid gap-2 sm:grid-cols-2">{fields.map((field) => <label key={field} className="text-sm capitalize">{field}
            <select className="ml-2 rounded border p-2" value={mapping[field] ?? ""} onChange={(e) => setMapping({ ...mapping, [field]: e.target.value === "" ? undefined : Number(e.target.value) })}>
              <option value="">Not mapped</option>{file.headers.map((header, index) => <option key={index} value={index}>{header} (column {index + 1})</option>)}
            </select>
          </label>)}</div>
          <Button type="button" disabled={busy || !canWrite} onClick={applyMapping}>Copy selected row to review</Button>
        </>}
        {file && <div className="space-y-3 rounded border p-3">
          <p className="text-sm">Optional Gemini extraction sends the text below to Google, including any personal data it contains. Remove anything you do not want to send. AI results may be incorrect.</p>
          <label className="block text-sm">Text to send ({aiSource.length}/20,000 characters)<textarea value={aiSource} disabled={busy} onChange={(e) => { setAiSource(e.target.value); setAiResult(null); }} className="mt-2 min-h-32 w-full rounded-md border p-3" /></label>
          {aiAvailable ? <Button type="button" variant="outline" disabled={busy || !canWrite} onClick={() => void extract()}>Send text to Gemini for suggestions</Button> : <p className="text-sm">AI extraction is not enabled. You can still enter or map values manually.</p>}
          {aiResult && <>
            <p className="text-sm font-semibold">Suggestions — source matches are not proof that the value is correct</p>
            <ul className="space-y-2 text-sm">{fields.map((field) => {
              const suggestion = aiResult.suggestions[field];
              return <li key={field}><strong className="capitalize">{field}:</strong> {suggestion ? <><span className="whitespace-pre-wrap">{suggestion.value}</span><p className="whitespace-pre-wrap text-muted-foreground">Source: {suggestion.evidence}</p></> : "Not found"}</li>;
            })}</ul>
            {aiResult.omitted.length > 0 && <p className="text-sm">Unsupported or unverified suggestions omitted: {aiResult.omitted.join(", ")}.</p>}
            <Button type="button" variant="outline" disabled={busy || !canWrite} onClick={() => applySuggestions(aiResult.suggestions)}>Copy suggestions into a new review</Button>
          </>}
        </div>}
      </CardContent>
    </Card>
    <Card><CardHeader><CardTitle>{editing ? "Edit draft" : "Review invoice"}</CardTitle><CardDescription>Enter the invoice total, not a payment instruction. Dates must be YYYY-MM-DD. Check the source before saving.</CardDescription></CardHeader>
      <CardContent><form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Driver name<Input value={form.driver} maxLength={120} required onChange={(e) => setForm({ ...form, driver: e.target.value })} /></label>
        <label className="text-sm">{setup?.referenceLabel || "Invoice reference"}<Input value={form.reference} maxLength={100} required onChange={(e) => setForm({ ...form, reference: e.target.value })} /></label>
        <label className="text-sm">Invoice date<Input type="date" value={form.date} required onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
        <label className="text-sm">Currency<select className="mt-1 block w-full rounded-md border p-2" value={form.currency} required onChange={(e) => setForm({ ...form, currency: e.target.value as Form["currency"] })}><option value="">Select currency</option><option>GBP</option><option>EUR</option><option>USD</option></select></label>
        <label className="text-sm">Total amount<Input value={form.amount} inputMode="decimal" placeholder="0.00" required onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
        <label className="text-sm sm:col-span-2">Details<textarea className="mt-1 min-h-24 w-full rounded-md border p-3" value={form.details} maxLength={4000} onChange={(e) => setForm({ ...form, details: e.target.value })} /></label>
        <div className="flex gap-2"><Button type="submit" disabled={busy || !canWrite}>Save draft</Button>{editing && <Button type="button" variant="outline" onClick={() => { setEditing(null); setForm({ ...emptyForm(), currency: setup?.defaultCurrency || "" }); }}>Cancel edit</Button>}</div>
      </form></CardContent>
    </Card>
    <Card><CardHeader><CardTitle>Invoices</CardTitle><CardDescription>Only approved invoices are included in the CSV. Download and send it manually; exports already downloaded cannot be recalled.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <Button type="button" variant="outline" disabled={!approved.length} onClick={download}>Download approved CSV</Button>
        {invoices.length === 0 && <p className="text-sm">No invoices yet.</p>}
        {invoices.map((invoice) => <article key={invoice.id} className="space-y-2 rounded border p-3 text-sm">
          <p><strong>{invoice.driver}</strong> — {invoice.reference} — {invoice.status}</p>
          <p>{invoice.date} · {invoice.currency} {formatAmount(invoice.amountMinor)}</p>
          {invoice.details && <p className="whitespace-pre-wrap">{invoice.details}</p>}
          <div className="flex flex-wrap gap-2">
            {invoice.status === "draft" && <><Button type="button" variant="outline" disabled={busy || !canWrite} onClick={() => edit(invoice)}>Edit</Button><Button type="button" disabled={busy || !canWrite || editing === invoice.id} onClick={() => { if (window.confirm("Have you checked every value against the source? Approved invoices cannot be edited.")) void perform(() => request("PUT", { id: invoice.id, revision: invoice.revision }).then(() => undefined), "Invoice approved."); }}>Approve</Button></>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => { if (window.confirm("Permanently delete this invoice? Previously downloaded exports cannot be recalled.")) void perform(() => request("DELETE", { id: invoice.id }).then(() => { if (editing === invoice.id) { setEditing(null); setForm(emptyForm()); } }), "Invoice deleted."); }}>Delete</Button>
          </div>
        </article>)}
      </CardContent>
    </Card>
  </main>;
}
