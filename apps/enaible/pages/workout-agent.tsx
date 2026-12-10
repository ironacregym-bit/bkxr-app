import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Exercise, Workout } from "@/lib/workout-schemas";
import { parseExerciseImport } from "@/lib/exercise-import";

type Draft = { id: string; status: "draft" | "published"; workout: Workout; createdAt: string };
type Execution = { executionId: string; status: string; startedAt: string };
type Subscription = { tenantId: string; status: string; canWrite: boolean; canSubscribe: boolean; canManageBilling: boolean; canManage: boolean; canUseAgent: boolean; canConfigureAgent: boolean; canApproveAgent: boolean };
const sections = ["warmup", "strength", "conditioning", "core", "cooldown"] as const;

async function api(url: string, method = "GET", body?: unknown) {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}

export default function WorkoutAgentPage() {
  const router = useRouter();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [name, setName] = useState("");
  const [equipment, setEquipment] = useState("");
  const [importPreview, setImportPreview] = useState<{ name: string; equipment: string }[] | null>(null);
  const importVersion = useRef(0);
  const [classType, setClassType] = useState("Farm Strong");
  const [classSize, setClassSize] = useState(12);
  const [duration, setDuration] = useState(20);
  const [format, setFormat] = useState("");
  const [focus, setFocus] = useState("");
  const [requirements, setRequirements] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const activeResponse = await fetch("/api/organizations/active");
    if (activeResponse.status === 401) { await router.replace("/login"); return; }
    const active = await activeResponse.json();
    if (!activeResponse.ok) throw new Error(active.error || "Select an organisation on the dashboard");
    const entitlement = await api("/api/agents/subscription?agentId=workout-builder");
    setSubscription(entitlement);
    if (!entitlement.canWrite || !entitlement.canUseAgent) return;
    const [data, logs] = await Promise.all([
      api("/api/workout/drafts"),
      api("/api/agents/logs?agentId=workout-builder"),
    ]);
    setExercises(data.exercises);
    setDrafts(data.drafts);
    setExecutions(logs.executions);
  }, [router]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load agent"));
  }, [load]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed"); }
    finally { setBusy(false); }
  }

  function addExercise(event: FormEvent) {
    event.preventDefault();
    void perform(async () => { await api("/api/workout/exercises", "POST", { name, equipment }); setName(""); setEquipment(""); });
  }

  function generate(event: FormEvent) {
    event.preventDefault();
    void perform(async () => { await api("/api/workout/generate", "POST", { classType, classSize, duration, format, focus, requirements }); });
  }

  async function billing(action: "checkout" | "portal") {
    setBusy(true);
    setError("");
    try {
      if (!subscription) throw new Error("Agent access is not available. Reload the page.");
      const response = await fetch("/api/agents/subscription", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Expected-Organization": subscription.tenantId },
        body: JSON.stringify({ agentId: "workout-builder", action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not open billing");
      const destination = new URL(result.url);
      if (destination.protocol !== "https:" || !["checkout.stripe.com", "billing.stripe.com"].includes(destination.hostname)) throw new Error("Invalid billing destination");
      window.location.assign(result.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open billing");
      setBusy(false);
    }
  }

  async function previewImport(file: File | undefined) {
    const version = ++importVersion.current;
    setImportPreview(null);
    setError("");
    if (!file) return;
    try {
      if (file.size > 80000) throw new Error("Choose an exercise file no larger than 80 KB.");
      const exercises = parseExerciseImport(file.name, await file.text());
      if (version === importVersion.current) setImportPreview(exercises);
    } catch (e) {
      if (version === importVersion.current) setError(e instanceof Error ? e.message : "Could not read exercise file");
    }
  }

  const label = (id: string) => exercises.find((exercise) => exercise.id === id)?.name || `Unavailable exercise (${id})`;

  if (!subscription?.canWrite || !subscription.canUseAgent) {
    return <main className="mx-auto max-w-3xl space-y-4 p-6">
      <Link href="/marketplace" className="text-sm text-primary">Back to marketplace</Link>
      <h1 className="text-3xl font-semibold">Workout builder</h1>
      {error ? <p role="alert" className="text-sm text-red-500">{error}</p>
        : <p className="text-sm text-muted-foreground">{subscription ? "Your account or organisation needs access to use this agent." : "Checking access..."}</p>}
      {subscription && <Link href="/marketplace" className="text-sm font-medium text-primary">View access options</Link>}
    </main>;
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
      <h1 className="text-3xl font-semibold">Workout agent</h1>
      <p className="text-sm text-muted-foreground">Add your organisation’s exercises, generate a draft and review it before publishing. AI output may be unsafe or incorrect.</p>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <Card><CardHeader><CardTitle>Agent access</CardTitle><CardDescription>£5 per month per organisation for this agent. Saved workouts remain stored if a subscription ends.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">Status: {subscription ? subscription.status.replace(/_/g, " ") : "unavailable"}</p>
          {subscription && !subscription.canWrite && <p className="text-sm">An active subscription is required to run the agent or make changes. Organisation owners manage billing.</p>}
          {subscription?.canManage && subscription.canSubscribe && <Button type="button" disabled={busy} onClick={() => void billing("checkout")}>Subscribe or resume checkout</Button>}
          {subscription?.canManage && subscription.canManageBilling && <Button variant="outline" type="button" disabled={busy} onClick={() => void billing("portal")}>Manage billing</Button>}
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle>Exercise catalogue</CardTitle><CardDescription>Add up to 100 exercises available to this organisation.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addExercise} className="grid gap-3 sm:grid-cols-3">
            <Input aria-label="Exercise name" placeholder="Exercise name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} required />
            <Input aria-label="Equipment" placeholder="Equipment, if needed" maxLength={120} value={equipment} onChange={(e) => setEquipment(e.target.value)} />
            <Button disabled={busy || !subscription.canConfigureAgent} type="submit">Add exercise</Button>
          </form>
          <div className="space-y-3">
            <label className="block text-sm">Import exercises (JSON or CSV)
              <input type="file" accept=".json,.csv,application/json,text/csv" className="mt-2 block w-full" disabled={busy || !subscription.canConfigureAgent} onChange={(e) => void previewImport(e.target.files?.[0])} />
            </label>
            <p className="text-sm text-muted-foreground">JSON: an array of objects with name and equipment strings. CSV: name,equipment headers. Use an empty equipment string when none is required.</p>
            {importPreview && <div className="space-y-2 rounded-md border p-3">
              <p className="text-sm font-medium">Review {importPreview.length} exercises before importing</p>
              <ul className="max-h-48 overflow-auto text-sm">{importPreview.map((exercise, index) => <li key={index}>{exercise.name}{exercise.equipment ? ` — ${exercise.equipment}` : ""}</li>)}</ul>
              <Button type="button" disabled={busy || !subscription.canConfigureAgent} onClick={() => void perform(async () => { await api("/api/workout/import", "POST", { exercises: importPreview }); setImportPreview(null); })}>Confirm import</Button>
            </div>}
          </div>
          <ul className="space-y-2 text-sm">{exercises.map((exercise) => <li key={exercise.id} className="flex items-center justify-between gap-3"><span>{exercise.name}{exercise.equipment ? ` — ${exercise.equipment}` : ""}</span><Button variant="outline" type="button" disabled={busy || !subscription.canConfigureAgent} onClick={() => { if (window.confirm("Remove this exercise? Drafts using it cannot be approved.")) void perform(async () => { await api("/api/workout/exercises", "DELETE", { id: exercise.id }); }); }}>Remove</Button></li>)}</ul>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle>Generate a workout</CardTitle><CardDescription>Up to 20 generation attempts per organisation per UTC day. Class details, exercise catalogue and relevant document excerpts are sent to Gemini. <Link href="/knowledge" className="text-primary underline">Manage workout programme documents</Link>.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={generate} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Class type<Input value={classType} maxLength={80} onChange={(e) => setClassType(e.target.value)} required /></label>
            <label className="text-sm">Class size<Input type="number" min={1} max={100} value={classSize} onChange={(e) => setClassSize(Number(e.target.value))} required /></label>
            <label className="text-sm">Duration in minutes<Input type="number" min={5} max={180} value={duration} onChange={(e) => setDuration(Number(e.target.value))} required /></label>
            <label className="text-sm">Format<Input value={format} maxLength={80} onChange={(e) => setFormat(e.target.value)} /></label>
            <label className="text-sm">Focus<Input value={focus} maxLength={120} onChange={(e) => setFocus(e.target.value)} /></label>
            <label className="text-sm sm:col-span-2">Requirements<textarea className="mt-1 min-h-24 w-full rounded-md border border-input bg-background p-3" maxLength={2000} value={requirements} onChange={(e) => setRequirements(e.target.value)} /></label>
            <Button type="submit" disabled={busy || !subscription.canConfigureAgent || exercises.length === 0}>{busy ? "Working..." : "Generate draft"}</Button>
          </form>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle>Workout drafts</CardTitle><CardDescription>Review exercise selection, equipment, instructions and safety before approving.</CardDescription></CardHeader>
        <CardContent className="space-y-6">
          {drafts.length === 0 && <p className="text-sm text-muted-foreground">No drafts yet.</p>}
          {drafts.map((draft) => <article key={draft.id} className="space-y-3 rounded-md border border-border p-4">
            <h2 className="font-semibold">{draft.workout.title} <span className="text-xs text-muted-foreground">({draft.status})</span></h2>
            <p className="text-sm">{draft.workout.overview}</p>
            {sections.map((section) => draft.workout[section].length > 0 && <div key={section}><h3 className="text-sm font-semibold capitalize">{section}</h3><ul className="space-y-1 text-sm">{draft.workout[section].map((item, index) => <li key={`${item.exerciseId}-${index}`}><strong>{label(item.exerciseId)}:</strong> {item.instructions}</li>)}</ul></div>)}
            {draft.workout.coachNotes.length > 0 && <p className="text-sm">Coach notes: {draft.workout.coachNotes.join(" · ")}</p>}
            {draft.status === "draft" && <Button disabled={busy || !subscription.canApproveAgent} onClick={() => void perform(async () => { await api("/api/workout/drafts", "POST", { draftId: draft.id }); })}>Approve and publish</Button>}
          </article>)}
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle>Executions</CardTitle><CardDescription>Up to 100 runs; newest runs may not appear in this initial view.</CardDescription></CardHeader><CardContent className="space-y-2 text-sm">{executions.length === 0 ? "No executions yet." : executions.map((entry) => <p key={entry.executionId}>{entry.startedAt} — {entry.status} — {entry.executionId}</p>)}</CardContent></Card>
    </main>
  );
}
