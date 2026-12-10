import { useEffect, useState, type FormEvent } from "react";
import { Activity, BadgePoundSterling, CheckCircle2, Clock3, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DashboardMetrics, DashboardSettings } from "@/lib/dashboard-schemas";

type Props = { tenantId: string; canView: boolean };
type Period = 7 | 30 | 90;

function displayDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00.000Z`));
}

function ActivityChart({ data }: { data: DashboardMetrics["series"] }) {
  const max = Math.max(1, ...data.map((day) => day.runs));
  const column = 760 / data.length;
  return <div>
    <svg viewBox="0 0 800 220" className="h-52 w-full" role="img" aria-label="Daily agent runs, stacked by outcome" preserveAspectRatio="none">
      <title>Daily agent runs by outcome</title>
      {[0, 0.5, 1].map((level) => <g key={level}>
        <line x1="30" x2="790" y1={180 - level * 155} y2={180 - level * 155} stroke="currentColor" className="text-border" />
        <text x="23" y={184 - level * 155} textAnchor="end" fill="currentColor" className="text-muted-foreground" fontSize="10">{Number.isInteger(max * level) ? max * level : (max * level).toFixed(1)}</text>
      </g>)}
      {data.map((day, i) => {
        const x = 30 + column * i + column * 0.12;
        const width = Math.max(1, column * 0.76);
        const successHeight = day.succeeded / max * 155;
        const failHeight = day.failed / max * 155;
        const runningHeight = (day.runs - day.succeeded - day.failed) / max * 155;
        return <g key={day.date}>
          <title>{`${day.date}: ${day.runs} runs, ${day.succeeded} succeeded, ${day.failed} failed`}</title>
          <rect x={x} y={180 - successHeight} width={width} height={successHeight} fill="#22d3ee" />
          <rect x={x} y={180 - successHeight - failHeight} width={width} height={failHeight} fill="#fb7185" />
          <rect x={x} y={180 - successHeight - failHeight - runningHeight} width={width} height={runningHeight} fill="#fbbf24" />
        </g>;
      })}
      <text x="30" y="207" fill="currentColor" className="text-muted-foreground" fontSize="11">{displayDate(data[0].date)}</text>
      <text x="790" y="207" textAnchor="end" fill="currentColor" className="text-muted-foreground" fontSize="11">{displayDate(data[data.length - 1].date)}</text>
    </svg>
    <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
      <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-cyan-400" />Succeeded</span>
      <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-rose-400" />Failed</span>
      <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />Reported running</span>
    </div>
    <details className="mt-4 text-xs text-muted-foreground">
      <summary className="cursor-pointer">View daily figures</summary>
      <div className="mt-2 max-h-52 overflow-auto"><table className="w-full text-left">
        <thead><tr><th>Date (UTC)</th><th>Runs</th><th>Succeeded</th><th>Failed</th></tr></thead>
        <tbody>{data.map((day) => <tr key={day.date}><td>{day.date}</td><td>{day.runs}</td><td>{day.succeeded}</td><td>{day.failed}</td></tr>)}</tbody>
      </table></div>
    </details>
  </div>;
}

export default function DashboardAnalytics({ tenantId, canView }: Props) {
  const [period, setPeriod] = useState<Period>(30);
  const [revision, setRevision] = useState(0);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [minutes, setMinutes] = useState("");
  const [hourlyCost, setHourlyCost] = useState("");
  const [currency, setCurrency] = useState<DashboardSettings["currency"]>("GBP");

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    setMetrics(null); setError("");
    fetch(`/api/dashboard?days=${period}`, { signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load analytics.");
      if (result.tenantId !== tenantId) throw new Error("Your selected organisation changed. Reload the dashboard.");
      setMetrics(result);
      if (result.settings) {
        setMinutes(String(result.settings.minutesSavedPerRun));
        setHourlyCost((result.settings.hourlyCostMinor / 100).toFixed(2));
        setCurrency(result.settings.currency);
      }
    }).catch((e) => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load analytics.");
    });
    return () => controller.abort();
  }, [canView, period, revision, tenantId]);

  async function save(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    if (!/^\d{1,4}$/.test(minutes) || Number(minutes) > 1440 ||
        !/^\d{1,6}(?:\.\d{1,2})?$/.test(hourlyCost) || Number(hourlyCost) > 100000) {
      setError("Enter 0–1440 whole minutes and an hourly cost from 0 to 100,000, with up to two decimal places.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/dashboard", {
        method: "PUT", headers: { "Content-Type": "application/json", "X-Expected-Organization": tenantId },
        body: JSON.stringify({ minutesSavedPerRun: Number(minutes), hourlyCostMinor: Math.round(Number(hourlyCost) * 100), currency }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save savings assumptions.");
      setEditing(false); setNotice("Savings assumptions saved."); setRevision((value) => value + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save savings assumptions."); }
    finally { setSaving(false); }
  }

  if (!canView) return <Card><CardHeader><CardTitle>Performance overview</CardTitle>
    <CardDescription>Ask an organisation administrator for access to agent activity.</CardDescription></CardHeader></Card>;

  const savings = metrics?.savings;
  const money = savings?.amountMinor !== null && savings?.amountMinor !== undefined && savings.currency
    ? new Intl.NumberFormat("en-GB", { style: "currency", currency: savings.currency }).format(savings.amountMinor / 100) : "—";
  const figures = metrics && [
    { title: "Estimated money saved", value: money, note: metrics.canManageSettings ? "Gross labour estimate" : "Available to organisation managers", icon: BadgePoundSterling },
    { title: "Estimated hours saved", value: savings ? `${(savings.minutes / 60).toLocaleString("en-GB", { maximumFractionDigits: 1 })} hrs` : "—", note: "Based on successful runs", icon: Clock3 },
    { title: "Agent runs", value: metrics.runs.toLocaleString("en-GB"), note: `${metrics.running} reported running`, icon: Activity },
    { title: "Success rate", value: metrics.successRate === null ? "—" : `${Math.round(metrics.successRate * 100)}%`, note: `${metrics.succeeded} succeeded · ${metrics.failed} failed`, icon: CheckCircle2 },
  ];

  return <section aria-labelledby="performance-heading" className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-primary">Your impact</p>
        <h2 id="performance-heading" className="mt-1 text-xl font-semibold">Performance overview</h2>
        <p className="mt-1 text-sm text-muted-foreground">Actual run activity and estimated savings for your available agents.</p></div>
      <label className="text-sm text-muted-foreground">Period{" "}
        <select className="rounded-md border border-border bg-card px-3 py-2 text-foreground" value={period} onChange={(event) => setPeriod(Number(event.target.value) as Period)}>
          <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
        </select>
      </label>
    </div>
    {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    {!metrics && !error && <p className="text-sm text-muted-foreground">Loading your figures...</p>}
    {figures && metrics && <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {figures.map(({ title, value, note, icon: Icon }) => <Card key={title} className="overflow-hidden">
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-2"><p className="text-sm text-muted-foreground">{title}</p><span className="rounded-lg bg-primary/10 p-2 text-primary"><Icon className="h-4 w-4" /></span></div>
            <p className="mt-4 text-3xl font-semibold tracking-tight">{value}</p><p className="mt-2 text-xs text-muted-foreground">{note}</p>
          </CardContent>
        </Card>)}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.7fr_1fr]">
        <Card><CardHeader><CardTitle>Agent activity</CardTitle><CardDescription>Runs started each day · UTC · last {period} days</CardDescription></CardHeader>
          <CardContent>{metrics.runs ? <ActivityChart data={metrics.series} /> : <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-border text-center text-sm text-muted-foreground">No agent runs in this period yet.</div>}</CardContent>
        </Card>
        <Card><CardHeader><CardTitle>Run outcomes</CardTitle><CardDescription>Results for runs started in this period.</CardDescription></CardHeader><CardContent className="space-y-5">
          {[{ label: "Succeeded", value: metrics.succeeded, color: "bg-cyan-400" }, { label: "Failed", value: metrics.failed, color: "bg-rose-400" }, { label: "Reported running", value: metrics.running, color: "bg-amber-400" }].map((item) => <div key={item.label}>
            <div className="mb-2 flex justify-between text-sm"><span>{item.label}</span><strong>{item.value}</strong></div>
            <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${item.color}`} style={{ width: `${metrics.runs ? item.value / metrics.runs * 100 : 0}%` }} /></div>
          </div>)}
          <p className="text-xs text-muted-foreground">A run interrupted unexpectedly may still be marked running.</p>
        </CardContent></Card>
      </div>
      <Card><CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div>
        <CardTitle>How savings are estimated</CardTitle>
        <CardDescription className="mt-2">Successful runs × estimated minutes saved. A successful run means the agent produced a result, not that it was approved. Money saved is a gross labour estimate, not actual profit or provider costs.</CardDescription>
      </div>{metrics.canManageSettings && <Button variant="outline" type="button" onClick={() => setEditing(!editing)}><Settings2 className="h-4 w-4" />{editing ? "Close" : "Set assumptions"}</Button>}</div></CardHeader>
        <CardContent className="space-y-3">
          {!savings && <p className="text-sm text-muted-foreground">No estimates yet. An organisation owner or administrator can set the assumptions.</p>}
          {savings && <p className="text-sm text-muted-foreground">Current assumptions are applied to all successful runs in the selected period, including past runs. They may not reflect actual savings.</p>}
          {editing && metrics.canManageSettings && <form onSubmit={save} className="grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
            <label className="text-sm">Minutes saved per successful run<Input type="number" min={0} max={1440} step={1} required value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
            <label className="text-sm">Hourly labour cost<Input type="number" min={0} max={100000} step="0.01" required value={hourlyCost} onChange={(event) => setHourlyCost(event.target.value)} /></label>
            <label className="text-sm">Currency<select className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3" value={currency} onChange={(event) => setCurrency(event.target.value as DashboardSettings["currency"])}><option value="GBP">GBP (£)</option><option value="EUR">EUR (€)</option><option value="USD">USD ($)</option></select></label>
            <div className="sm:col-span-3"><Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save assumptions"}</Button></div>
          </form>}
        </CardContent>
      </Card>
    </>}
  </section>;
}
