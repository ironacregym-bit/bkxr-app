import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { signOut } from "next-auth/react";
import { Bot, CheckCircle2, CirclePause, LayoutDashboard, ListChecks, LogOut, Settings2, ShoppingBag, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import DashboardAnalytics from "@/components/dashboard-analytics";
import type { OrganizationMembership } from "@/lib/schemas";

type User = { uid: string; email: string | null; name: string | null };
type WorkoutSummary = { drafts: number; running: number };
type InvoiceSummary = { drafts: number; running: number };

const navigation = [
  { label: "Dashboard", href: "#dashboard", icon: LayoutDashboard },
  { label: "Tasks & approvals", href: "#tasks", icon: CheckCircle2 },
  { label: "Next steps", href: "#next-steps", icon: ListChecks },
  { label: "Agents running", href: "#running", icon: Sparkles },
  { label: "Agents idle", href: "#idle", icon: CirclePause },
  { label: "Organisation settings", href: "/organization-settings", icon: Settings2 },
  { label: "Marketplace", href: "/marketplace", icon: ShoppingBag },
];

async function json(response: Response, fallback: string) {
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || fallback);
  return result;
}

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationMembership[]>([]);
  const [activeOrganization, setActiveOrganization] = useState<OrganizationMembership | null>(null);
  const [organizationName, setOrganizationName] = useState("");
  const [workout, setWorkout] = useState<WorkoutSummary | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary | null>(null);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadWorkspace = useCallback(async () => {
    setLoading(true); setError(""); setWorkout(null); setInvoices(null); setPlatformAdmin(false);
    try {
      const userResponse = await fetch("/api/auth/me");
      if (userResponse.status === 401) { await router.replace("/login"); return; }
      setUser((await json(userResponse, "Could not load your account")).user);
      setOrganizations((await json(await fetch("/api/organizations"), "Could not load organisations")).organizations);
      const activeResponse = await fetch("/api/organizations/active");
      if (activeResponse.status === 403) { setActiveOrganization(null); return; }
      if (activeResponse.status === 401) { await router.replace("/login"); return; }
      const organization: OrganizationMembership = (await json(activeResponse, "Could not load your organisation")).organization;
      setActiveOrganization(organization);
      const canViewAgents = ["platform_admin", "owner", "administrator", "operator", "approver"].includes(organization.role);
      const problems: string[] = [];
      await Promise.all([
        (async () => {
          if (!canViewAgents) return;
          const access = await json(await fetch("/api/agents/subscription?agentId=workout-builder"), "Could not check agent access");
          if (!access.canWrite) return;
          const [drafts, logs] = await Promise.all([
            fetch("/api/workout/drafts").then((response) => json(response, "Could not load tasks")),
            fetch("/api/agents/logs?agentId=workout-builder").then((response) => json(response, "Could not load agent activity")),
          ]);
          setWorkout({
            drafts: drafts.drafts.filter((draft: { status: string }) => draft.status === "draft").length,
            running: logs.executions.filter((run: { status: string }) => run.status === "running").length,
          });
        })().catch((e) => { problems.push(e instanceof Error ? e.message : "Could not load agent activity"); }),
        (async () => {
          if (!["owner", "administrator"].includes(organization.role)) return;
          const setup = await json(await fetch("/api/invoice-agent/setup"), "Could not check invoice access");
          if (!setup.subscribed) return;
          const data = await json(await fetch("/api/invoice-agent/invoices"), "Could not load invoice tasks");
          if (data.canWrite) {
            const logs = await json(await fetch("/api/agents/logs?agentId=invoice-processor"), "Could not load invoice activity");
            setInvoices({
              drafts: data.invoices.filter((invoice: { status: string }) => invoice.status === "draft").length,
              running: logs.executions.filter((run: { status: string }) => run.status === "running").length,
            });
          }
        })().catch((e) => { problems.push(e instanceof Error ? e.message : "Could not load invoice tasks"); }),
        (async () => {
          if (!["platform_admin", "owner", "administrator"].includes(organization.role)) return;
          const response = await fetch("/api/agents/grant?agentId=workout-builder");
          if (response.ok) setPlatformAdmin(true);
          else if (response.status !== 403) await json(response, "Could not check administrator access");
        })().catch((e) => { problems.push(e instanceof Error ? e.message : "Could not check administrator access"); }),
      ]);
      if (problems.length) setError(problems.join(" "));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your workspace");
    } finally { setLoading(false); }
  }, [router]);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  async function selectOrganization(tenantId: string) {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/organizations/select", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tenantId }),
      });
      if (!response.ok) await json(response, "Could not select organisation");
      await loadWorkspace();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not select organisation");
      return false;
    } finally { setSaving(false); }
  }

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const result = await json(await fetch("/api/organizations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: organizationName }),
      }), "Could not create organisation");
      setOrganizationName("");
      if (await selectOrganization(result.organization.tenantId)) await router.push("/welcome");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create organisation"); }
    finally { setSaving(false); }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    await signOut({ redirect: false });
    await router.replace("/login");
  }

  if (loading) return <main className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Loading your workspace...</main>;
  if (!user) return <main className="p-6" role="alert">{error || "Could not load your account."}</main>;

  return <div id="dashboard" className="min-h-screen md:grid md:grid-cols-[248px_1fr]">
    <aside className="border-b border-border bg-card/50 md:min-h-screen md:border-b-0 md:border-r">
      <div className="flex h-16 items-center gap-3 border-b border-border px-6">
        <span className="rounded-lg bg-primary p-2 text-primary-foreground"><Bot className="h-5 w-5" /></span>
        <span className="text-lg font-semibold">EnAIble</span>
      </div>
      <nav aria-label="Workspace navigation" className="flex gap-1 overflow-x-auto p-3 md:block md:space-y-1">
        {navigation.map(({ label, href, icon: Icon }) => <Link key={href} href={href} className="flex shrink-0 items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><Icon className="h-4 w-4" />{label}</Link>)}
        {platformAdmin && <Link href="/agent-access" className="flex shrink-0 items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><Settings2 className="h-4 w-4" />Manage access</Link>}
      </nav>
    </aside>
    <div className="min-w-0">
      <header className="flex min-h-16 items-center justify-between gap-4 border-b border-border px-5 py-3 md:px-8">
        <label className="text-xs text-muted-foreground">Organisation
          <select aria-label="Select organisation" className="ml-3 max-w-48 bg-transparent text-sm font-medium text-foreground" disabled={saving || organizations.length === 0} onChange={(event) => void selectOrganization(event.target.value)} value={activeOrganization?.tenantId || ""}>
            {!activeOrganization && <option value="">Select organisation</option>}
            {organizations.map((organization) => <option className="bg-card" key={organization.tenantId} value={organization.tenantId}>{organization.name}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => void handleSignOut()} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><LogOut className="h-4 w-4" />Sign out</button>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-5 py-9 md:px-8">
        <div><p className="text-sm font-medium text-primary">{activeOrganization?.name || "Getting started"}</p>
          <h1 className="mt-2 text-3xl font-semibold">{activeOrganization ? `Welcome${user.name ? `, ${user.name.split(" ")[0]}` : ""}` : "Set up your organisation"}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{activeOrganization ? "See what needs your attention and manage the agents available to your organisation." : "Create an organisation or choose one you already belong to."}</p></div>
        {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</p>}
        {!activeOrganization ? <div className="grid gap-6 md:grid-cols-2">
          <Card><CardHeader><CardTitle>Create an organisation</CardTitle><CardDescription>You can invite your team after creating it.</CardDescription></CardHeader><CardContent>
            <form onSubmit={createOrganization} className="flex gap-3"><Input aria-label="Organisation name" maxLength={80} minLength={2} onChange={(event) => setOrganizationName(event.target.value)} placeholder="Organisation name" required value={organizationName} /><Button disabled={saving} type="submit">Create</Button></form>
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Your organisations</CardTitle><CardDescription>Choose an organisation to continue.</CardDescription></CardHeader><CardContent className="space-y-2">
            {organizations.length === 0 ? <p className="text-sm text-muted-foreground">No organisations yet.</p> : organizations.map((organization) => <button key={organization.tenantId} type="button" disabled={saving} onClick={() => void selectOrganization(organization.tenantId)} className="block w-full rounded-md border border-border p-3 text-left text-sm hover:bg-muted">{organization.name}</button>)}
          </CardContent></Card>
        </div> : <>
          <DashboardAnalytics key={activeOrganization.tenantId} tenantId={activeOrganization.tenantId} canView={["platform_admin", "owner", "administrator", "operator", "approver"].includes(activeOrganization.role)} />
          <div className="grid gap-5 md:grid-cols-2">
            <Card id="tasks"><CardHeader><CardTitle>Tasks & approvals</CardTitle><CardDescription>Things that need a person’s review.</CardDescription></CardHeader><CardContent className="space-y-3">
              {workout && <Link href="/workout-agent" className="block rounded-md border border-border p-3 text-sm hover:bg-muted">Workout drafts to review: <strong>{workout.drafts}</strong></Link>}
              {invoices && <Link href="/invoice-agent" className="block rounded-md border border-border p-3 text-sm hover:bg-muted">Invoice drafts to review: <strong>{invoices.drafts}</strong></Link>}
              {!workout && !invoices && <p className="text-sm text-muted-foreground">{error ? "Some tasks could not be loaded." : "No available agent tasks to show."}</p>}
            </CardContent></Card>
            <Card id="next-steps"><CardHeader><CardTitle>Next steps</CardTitle><CardDescription>Get more from your workspace.</CardDescription></CardHeader><CardContent className="space-y-3">
              {!workout && <Link href="/marketplace" className="block text-sm text-primary">Explore the marketplace</Link>}
              {workout && <Link href="/workout-agent" className="block text-sm text-primary">Open your workout builder</Link>}
              <Link href="/organization-settings" className="block text-sm text-primary">Manage your organisation</Link>
            </CardContent></Card>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <Card id="running"><CardHeader><CardTitle>Agents running</CardTitle><CardDescription>Based on up to 100 recorded runs per agent.</CardDescription></CardHeader><CardContent className="space-y-2">
              {Boolean(workout?.running) && <p className="text-sm">Workout builder: {workout?.running} reported running</p>}
              {Boolean(invoices?.running) && <p className="text-sm">Invoice processing: {invoices?.running} reported running</p>}
              {!workout?.running && !invoices?.running && <p className="text-sm text-muted-foreground">{error ? "Some activity could not be loaded." : "No running agents in the loaded records."}</p>}
              <p className="text-xs text-muted-foreground">Records may be incomplete, and an interrupted run may still be reported as running.</p>
            </CardContent></Card>
            <Card id="idle"><CardHeader><CardTitle>Agents idle</CardTitle><CardDescription>Agents available when you need them.</CardDescription></CardHeader><CardContent className="space-y-2">
              {workout && !workout.running && <Link href="/workout-agent" className="block text-sm font-medium text-primary">Workout builder — no running activity in loaded records</Link>}
              {invoices && !invoices.running && <Link href="/invoice-agent" className="block text-sm font-medium text-primary">Invoice processing — no running activity in loaded records</Link>}
              {(!workout || workout.running > 0) && (!invoices || invoices.running > 0) && <p className="text-sm text-muted-foreground">{error ? "Some activity could not be loaded." : "No idle agents to show."}</p>}
            </CardContent></Card>
          </div>
        </>}
      </main>
    </div>
  </div>;
}
