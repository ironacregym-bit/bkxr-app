import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import {
  Activity,
  Bot,
  CheckCircle2,
  ChevronDown,
  FileText,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Settings2,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { OrganizationMembership } from "@/lib/schemas";

type User = {
  uid: string;
  email: string | null;
  name: string | null;
};
type InvoiceSummary = {
  subscribed: boolean;
  setupComplete: boolean;
  drafts: number;
  approved: number;
  recent: Array<{ id: string; reference: string; status: string; createdAt: string }>;
};

const navigation = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Agents", icon: Bot },
  { label: "Workflows", icon: Workflow },
  { label: "Tasks & approvals", icon: CheckCircle2 },
  { label: "Documents", icon: FileText },
  { label: "Activity & logs", icon: Activity },
  { label: "Organisation settings", icon: Settings2 },
  { label: "Email & MCP", icon: Mail },
];

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<
    OrganizationMembership[]
  >([]);
  const [activeOrganization, setActiveOrganization] =
    useState<OrganizationMembership | null>(null);
  const [organizationName, setOrganizationName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [invoiceSummary, setInvoiceSummary] = useState<InvoiceSummary | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const userResponse = await fetch("/api/auth/me");
      if (userResponse.status === 401) {
        await router.replace("/login");
        return;
      }
      const userResult = await userResponse.json();
      if (!userResponse.ok) {
        throw new Error(userResult.error || "Could not load your account");
      }
      setUser(userResult.user);

      const organizationsResponse = await fetch("/api/organizations");
      const organizationsResult = await organizationsResponse.json();
      if (!organizationsResponse.ok) {
        throw new Error(
          organizationsResult.error || "Could not load organisations"
        );
      }
      setOrganizations(organizationsResult.organizations);

      const activeResponse = await fetch("/api/organizations/active");
      if (activeResponse.ok) {
        const activeResult = await activeResponse.json();
        setActiveOrganization(activeResult.organization);
        setInvoiceSummary(null);
        if (["owner", "administrator"].includes(activeResult.organization.role)) {
          const [setupResponse, invoicesResponse] = await Promise.all([
            fetch("/api/invoice-agent/setup"),
            fetch("/api/invoice-agent/invoices"),
          ]);
          const [setup, invoiceData] = await Promise.all([setupResponse.json(), invoicesResponse.json()]);
          if (!setupResponse.ok || !invoicesResponse.ok) throw new Error(setup.error || invoiceData.error || "Could not load invoice summary.");
          setInvoiceSummary({
            subscribed: setup.subscribed,
            setupComplete: Boolean(setup.setup),
            drafts: invoiceData.invoices.filter((invoice: { status: string }) => invoice.status === "draft").length,
            approved: invoiceData.invoices.filter((invoice: { status: string }) => invoice.status === "approved").length,
            recent: invoiceData.invoices.slice(0, 5),
          });
        }
      } else if (activeResponse.status === 403) {
        setActiveOrganization(null);
        setInvoiceSummary(null);
      } else if (activeResponse.status === 401) {
        await router.replace("/login");
        return;
      } else {
        const activeError = await activeResponse.json();
        throw new Error(
          activeError.error || "Could not load the active organisation"
        );
      }
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load your workspace"
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  async function selectOrganization(tenantId: string) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/organizations/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });
      const result =
        response.status === 204 ? {} : await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Could not select organisation");
      }
      await loadWorkspace();
      return true;
    } catch (selectError) {
      setError(
        selectError instanceof Error
          ? selectError.message
          : "Could not select organisation"
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: organizationName }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Could not create organisation");
      }
      setOrganizationName("");
      if (await selectOrganization(result.organization.tenantId)) await router.push("/welcome");
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Could not create organisation"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    await signOut({ redirect: false });
    await router.replace("/login");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading your secure workspace...
      </main>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-screen md:grid md:grid-cols-[248px_1fr]">
      <aside className="hidden border-r border-border/80 bg-card/50 md:flex md:flex-col">
        <div className="flex h-16 items-center gap-3 border-b border-border/80 px-6">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Bot className="h-5 w-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">EnAIble</span>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-5">
          {navigation.map((item) => {
            const Icon = item.icon;
            const className =
              "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
            if (item.label === "Organisation settings") {
              return (
                <Link className={className} href="/organization-settings" key={item.label}>
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            }
            if (item.label === "Agents") {
              return (
                <Link className={className} href="/agent-builder" key={item.label}>
                  <Icon className="h-4 w-4" />
                  Agent builder
                </Link>
              );
            }
            if (item.label === "Documents") {
              return (
                <Link className={className} href="/knowledge" key={item.label}>
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            }
            if (item.label === "Email & MCP") {
              return (
                <Link
                  className={className}
                  href="/integrations/email"
                  key={item.label}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            }
            return (
              <div
                aria-current={item.active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm ${
                  item.active
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground"
                }`}
                key={item.label}
                title={
                  item.active
                    ? undefined
                    : "Available in a later platform milestone"
                }
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </div>
            );
          })}
        </nav>
        <div className="border-t border-border/80 p-4">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-sm font-medium">
              {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {user.name || user.email}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {activeOrganization?.role || "Account"}
              </p>
            </div>
            <button
              aria-label="Sign out"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={handleSignOut}
              type="button"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex h-16 items-center justify-between border-b border-border/80 px-5 md:px-8">
          <div className="flex items-center gap-3">
            <Menu className="h-5 w-5 text-muted-foreground md:hidden" />
            <div>
              <p className="text-xs text-muted-foreground">Workspace</p>
              <select
                aria-label="Select organisation"
                className="max-w-64 bg-transparent text-sm font-medium outline-none"
                disabled={saving || organizations.length === 0}
                onChange={(event) =>
                  selectOrganization(event.target.value)
                }
                value={activeOrganization?.tenantId || ""}
              >
                {!activeOrganization && (
                  <option className="bg-card" value="">
                    Select organisation
                  </option>
                )}
                {organizations.map((organization) => (
                  <option
                    className="bg-card"
                    key={organization.tenantId}
                    value={organization.tenantId}
                  >
                    {organization.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Secure workspace
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-5 py-9 md:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-sm font-medium text-primary">
                {activeOrganization?.name || "Getting started"}
              </p>
              <h1 className="text-3xl font-semibold tracking-tight">
                {activeOrganization
                  ? "Your dashboard"
                  : "Set up your organisation"}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {activeOrganization
                  ? "Your organisation workspace is ready for its first agent."
                  : "Create an organisation or choose one you already belong to."}
              </p>
            </div>
            <Button
              className="md:hidden"
              onClick={handleSignOut}
              variant="outline"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </div>

          {error && (
            <div
              className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
              role="alert"
            >
              {error}
            </div>
          )}

          {!activeOrganization ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Create an organisation</CardTitle>
                  <CardDescription>
                    You will become its owner and can invite teammates after
                    creation.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    className="flex flex-col gap-3 sm:flex-row"
                    onSubmit={createOrganization}
                  >
                    <Input
                      aria-label="Organisation name"
                      maxLength={80}
                      minLength={2}
                      onChange={(event) =>
                        setOrganizationName(event.target.value)
                      }
                      placeholder="e.g. Acme Operations"
                      required
                      value={organizationName}
                    />
                    <Button disabled={saving} type="submit">
                      Create
                    </Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Your organisations</CardTitle>
                  <CardDescription>
                    Select a workspace you have already been added to.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {organizations.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No other organisations are linked to your account.
                    </p>
                  ) : (
                    organizations.map((organization) => (
                      <button
                        className="flex w-full items-center justify-between rounded-lg border border-border p-3 text-left transition-colors hover:bg-muted disabled:opacity-50"
                        disabled={saving}
                        key={organization.tenantId}
                        onClick={() =>
                          selectOrganization(organization.tenantId)
                        }
                        type="button"
                      >
                        <span>
                          <span className="block text-sm font-medium">
                            {organization.name}
                          </span>
                          <span className="text-xs capitalize text-muted-foreground">
                            {organization.role.replace("_", " ")}
                          </span>
                        </span>
                        <ChevronDown className="h-4 w-4 -rotate-90 text-muted-foreground" />
                      </button>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          ) : (
            <>
              {(activeOrganization.role === "owner" || activeOrganization.role === "administrator") && (
                <Card className="mb-6">
                  <CardHeader>
                    <CardTitle>Invoice processing agent</CardTitle>
                    <CardDescription>
                      Activate a free subscription and configure your invoice review preferences.
                      Processing remains limited to the configured pilot organisation.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-3">
                    <Link href="/invoice-setup" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:brightness-110">Set up invoice agent</Link>
                    <Link href="/invoice-agent" className="inline-flex h-10 items-center rounded-md border border-border px-4 text-sm font-medium hover:bg-muted">Open invoice pilot</Link>
                  </CardContent>
                </Card>
              )}
              {invoiceSummary && <div className="grid gap-4 sm:grid-cols-3">
                {[
                  {
                    label: "Invoice subscription",
                    value: invoiceSummary.subscribed ? "Active" : "Not active",
                    note: invoiceSummary.setupComplete ? "Setup complete" : "Setup not completed",
                    icon: Bot,
                  },
                  {
                    label: "Invoice drafts",
                    value: invoiceSummary.drafts,
                    note: "Awaiting review and approval",
                    icon: CheckCircle2,
                  },
                  {
                    label: "Approved invoices",
                    value: invoiceSummary.approved,
                    note: "Available for CSV export",
                    icon: FileText,
                  },
                ].map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <Card key={metric.label}>
                      <CardContent className="flex items-start justify-between p-5">
                        <div>
                          <p className="text-sm text-muted-foreground">
                            {metric.label}
                          </p>
                          <p className="mt-2 text-3xl font-semibold">
                            {metric.value}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {metric.note}
                          </p>
                        </div>
                        <span className="rounded-lg bg-primary/10 p-2 text-primary">
                          <Icon className="h-4 w-4" />
                        </span>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>}

              <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
                <Card>
                  <CardHeader>
                    <CardTitle>Recent invoices</CardTitle>
                    <CardDescription>
                      The five most recently created invoices in this organisation.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {!invoiceSummary ? <p className="text-sm text-muted-foreground">Invoice details are available to organisation owners and administrators.</p>
                      : invoiceSummary.recent.length === 0 ? <p className="text-sm text-muted-foreground">No invoices yet.</p>
                      : invoiceSummary.recent.map((invoice) => <div key={invoice.id} className="flex items-center justify-between gap-4 rounded-md border border-border p-3 text-sm">
                        <span className="min-w-0 truncate">{invoice.reference}</span>
                        <span className="shrink-0 capitalize text-muted-foreground">{invoice.status} · {invoice.createdAt.slice(0, 10)}</span>
                      </div>)}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>Next steps</CardTitle>
                    <CardDescription>Manage your workspace and available agents.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <Link href="/knowledge" className="block text-sm text-primary">Manage organisation knowledge</Link>
                    <Link href="/agent-builder" className="block text-sm text-primary">Open agent builder</Link>
                    <Link href="/workout-agent" className="block text-sm text-primary">Open workout agent</Link>
                    <Link href="/organization-settings" className="block text-sm text-primary">Organisation settings</Link>
                    <form className="space-y-2 border-t border-border pt-4" onSubmit={createOrganization}>
                      <label className="block text-sm" htmlFor="new-organisation">Create another organisation</label>
                      <Input id="new-organisation" maxLength={80} minLength={2} onChange={(event) => setOrganizationName(event.target.value)} placeholder="Organisation name" required value={organizationName} />
                      <Button disabled={saving} type="submit" variant="outline">Create organisation</Button>
                    </form>
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
