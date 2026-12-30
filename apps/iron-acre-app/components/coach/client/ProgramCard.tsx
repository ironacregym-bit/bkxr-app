import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchJson, Field, formatDate, FormPanel, Notice, Select, Stat, todayYMD } from "./shared";

type Program = { program_id: string; name?: string; weeks?: number };

function endDate(start: string, weeks: number) {
  const date = new Date(`${start}T12:00:00`);
  if (Number.isNaN(date.getTime()) || weeks < 1) return null;
  date.setDate(date.getDate() + weeks * 7 - 1);
  return date;
}

export default function ProgramCard({ profile, userEmail, onAssigned }: { profile: any; userEmail: string; onAssigned: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const { data, error: loadError } = useSWR<{ programs?: Program[] }>(
    open ? "/api/programs/admin/list" : null, fetchJson, { revalidateOnFocus: false }
  );
  const programs = data?.programs || [];

  const [programId, setProgramId] = useState("");
  const [gymId, setGymId] = useState("");
  const [start, setStart] = useState(todayYMD);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selected = programs.find((p) => p.program_id === programId);
  const projected = selected ? endDate(start, Number(selected.weeks ?? 12)) : null;

  function openPanel() {
    setProgramId(String(profile.active_program_id || ""));
    setGymId(String(profile.gym_id || "g1"));
    setError(null);
    setSuccess(null);
    setOpen(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/members/programs/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_email: userEmail, gym_id: gymId, program_id: programId, start_date: start, note: note || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Failed to assign programme");
      await onAssigned();
      setSuccess(`${json?.program_name || "Programme"} assigned.`);
      setOpen(false);
    } catch (err: any) {
      setError(err?.message || "Failed to assign programme");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold uppercase">Programme</h2>
        <Button size="sm" variant="outline" onClick={openPanel}>Assign programme</Button>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active" value={profile.active_program_name || "None"} />
        <Stat label="Status" value={profile.active_program_status || "—"} />
        <Stat label="Start" value={formatDate(profile.active_program_start_date)} />
        <Stat label="End" value={formatDate(profile.active_program_end_date)} />
      </dl>
      <Notice success={success} />

      <FormPanel open={open} onClose={() => setOpen(false)} title="Assign programme" description={`Start a training block for ${userEmail}`}>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Programme">
            <Select value={programId} onChange={(e) => setProgramId(e.target.value)} required>
              <option value="">{data ? "Select a programme" : "Loading programmes…"}</option>
              {programs.map((p) => (
                <option key={p.program_id} value={p.program_id}>{p.name || p.program_id} · {p.weeks ?? 12} weeks</option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
            <Field label="Gym"><Input value={gymId} onChange={(e) => setGymId(e.target.value)} required /></Field>
          </div>
          <p className="text-sm text-muted-foreground">Ends {projected ? formatDate(projected) : "—"}</p>
          <Field label="Coach note (optional)"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Notice error={loadError ? "Unable to load programmes." : error} />
          <Button type="submit" disabled={saving || !programId}>{saving ? "Assigning…" : "Save assignment"}</Button>
        </form>
      </FormPanel>
    </Card>
  );
}
