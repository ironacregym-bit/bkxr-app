import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Bot, Code2, Copy, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { agentDraftInputSchema, type AgentDraft, type AgentDraftAction, type AgentDraftInput } from "@/lib/agent-drafts-schema";
import { generateAgentTemplate } from "@/lib/agent-template";

const emptyDraft: AgentDraftInput = { name: "", description: "", instructions: "" };

export default function AgentBuilder() {
  const router = useRouter();
  const [tenantId, setTenantId] = useState("");
  const [drafts, setDrafts] = useState<AgentDraft[]>([]);
  const [selected, setSelected] = useState<AgentDraft | null>(null);
  const [form, setForm] = useState<AgentDraftInput>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedFile, setSelectedFile] = useState(0);
  const original = selected || emptyDraft;
  const dirty = form.name !== original.name || form.description !== original.description || form.instructions !== original.instructions;
  const files = useMemo(() => {
    const parsed = agentDraftInputSchema.safeParse(form);
    return parsed.success ? generateAgentTemplate(parsed.data) : [];
  }, [form]);

  const load = useCallback(async (expectedTenant?: string) => {
    const response = await fetch("/api/agent-drafts");
    if (response.status === 401) { await router.replace("/login"); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load agent drafts.");
    if (expectedTenant && expectedTenant !== data.tenantId) throw new Error("Your active organisation changed. Reload the builder.");
    setTenantId(data.tenantId);
    setDrafts(data.drafts);
  }, [router]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load agent drafts."))
      .finally(() => setLoading(false));
  }, [load]);

  function choose(draft: AgentDraft | null) {
    if (dirty && !window.confirm("Discard unsaved changes?")) return;
    setSelected(draft);
    setForm(draft ? { name: draft.name, description: draft.description, instructions: draft.instructions } : emptyDraft);
    setError(""); setNotice("");
  }

  async function change(action: AgentDraftAction) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/agent-drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Expected-Organization": tenantId },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update agent draft.");
      setSelected(null); setForm(emptyDraft);
      setNotice(action.action === "delete" ? "Agent draft deleted." : "Agent draft saved.");
      try { await load(tenantId); }
      catch { setError("The change was saved, but the list could not be refreshed. Reload the page."); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update agent draft.");
    } finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void change(selected
      ? { action: "update", id: selected.id, revision: selected.revision, draft: form }
      : { action: "create", draft: form });
  }

  async function copyFile() {
    try {
      if (!files[selectedFile] || !navigator.clipboard) throw new Error("Clipboard unavailable.");
      await navigator.clipboard.writeText(files[selectedFile].content);
      setError(""); setNotice(`Copied ${files[selectedFile].path}.`);
    } catch {
      setError("Could not copy the file. Select and copy the preview manually.");
    }
  }

  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-primary">ENAIBLE / AGENT BUILDER</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Agent builder</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Configure your agent, review its Eve files and manage organisation drafts in one workspace.</p>
      </div>
      <Button variant="outline" type="button" disabled={busy || loading || !tenantId} onClick={() => choose(null)}><Plus className="mr-2 h-4 w-4" />New draft</Button>
    </div>
    <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
      <strong>Review-only workspace.</strong> Templates are generated locally and never run or deploy automatically. Tools, knowledge, workflows and customer-data processing are not connected. Do not enter secrets or customer data.
    </div>
    {error && <p role="alert" className="rounded-md border border-border p-3 text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <Card>
        <CardHeader><CardTitle>Agent drafts</CardTitle><CardDescription>Up to 50 drafts per organisation.</CardDescription></CardHeader>
        <CardContent className="space-y-2">
          {loading ? <p className="text-sm text-muted-foreground">Loading drafts...</p>
            : drafts.length === 0 ? <p className="text-sm text-muted-foreground">No drafts yet. Use the editor to create one.</p>
              : drafts.map((draft) => <button key={draft.id} type="button" disabled={busy}
                onClick={() => choose(draft)}
                aria-pressed={selected?.id === draft.id}
                className={`w-full rounded-md border p-3 text-left transition-colors hover:bg-muted ${selected?.id === draft.id ? "border-primary bg-primary/5" : "border-border"}`}>
                <span className="flex items-center gap-2 font-medium"><Bot className="h-4 w-4 shrink-0" />{draft.name}</span>
                <span className="mt-1 block text-xs text-muted-foreground">Draft · updated {draft.updatedAt.slice(0, 10)} UTC</span>
                {draft.description && <span className="mt-2 block break-words text-sm text-muted-foreground">{draft.description}</span>}
              </button>)}
        </CardContent>
      </Card>
      <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{selected ? "Agent overview" : "Create an agent"}</CardTitle>
          <CardDescription>1. Define the purpose and instructions. Only owners and administrators can manage drafts.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-5">
            <label htmlFor="agent-name" className="block space-y-2 text-sm font-medium">Name
              <Input id="agent-name" required minLength={2} maxLength={80} value={form.name} disabled={busy || loading || !tenantId} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Invoice assistant" />
            </label>
            <label htmlFor="agent-description" className="block space-y-2 text-sm font-medium">Description
              <Input id="agent-description" maxLength={500} value={form.description} disabled={busy || loading || !tenantId} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What should this agent help with?" />
            </label>
            <label htmlFor="agent-instructions" className="block space-y-2 text-sm font-medium">Instructions
              <textarea id="agent-instructions" required maxLength={6000} rows={12} value={form.instructions} disabled={busy || loading || !tenantId} onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                className="block w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-normal shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                placeholder="Describe the agent's role, boundaries and intended behaviour." />
            </label>
            <p className="text-xs text-muted-foreground">{form.instructions.length} / 6000 characters. Instructions do not grant permissions or bypass future approval checks.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || loading || !tenantId}><Save className="mr-2 h-4 w-4" />{selected ? "Save changes" : "Create draft"}</Button>
              {selected && <Button type="button" variant="outline" disabled={busy} onClick={() => {
                if (window.confirm(`Delete "${selected.name}"? This cannot be undone.`)) void change({ action: "delete", id: selected.id, revision: selected.revision });
              }}><Trash2 className="mr-2 h-4 w-4" />Delete draft</Button>}
            </div>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <CardTitle className="flex items-center gap-2"><Code2 className="h-5 w-5" />Eve code preview</CardTitle>
              <CardDescription>2. Review and copy the generated files. The preview reflects the current form, including unsaved edits.</CardDescription>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={files.length === 0} onClick={() => void copyFile()}><Copy className="h-4 w-4" />Copy file</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <p>Generated code has no default tools and denies session requests; Eve&apos;s health endpoint may remain public. Authentication, permissions and deployment require separate review. Instructions cannot grant access.</p>
          </div>
          {files.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">Enter a valid name and instructions to generate the preview.</p> : <>
            <div className="flex flex-wrap gap-2" aria-label="Generated files">
              {files.map((file, index) => <Button key={file.path} type="button" size="sm" variant={selectedFile === index ? "secondary" : "ghost"} aria-pressed={selectedFile === index} onClick={() => setSelectedFile(index)}>{file.path}</Button>)}
            </div>
            <pre aria-label={`Preview of ${files[selectedFile].path}`} className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-4 text-xs leading-relaxed"><code>{files[selectedFile].content}</code></pre>
            <p className="text-xs text-muted-foreground">Model: google/gemini-2.5-flash. No runtime, tools, customer data or AI model are invoked to generate these files.</p>
          </>}
        </CardContent>
      </Card>
      </div>
    </div>
  </main>;
}
