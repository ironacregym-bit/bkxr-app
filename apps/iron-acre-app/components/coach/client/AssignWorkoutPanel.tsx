import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchJson, Field, FormPanel, Notice, Select, todayYMD } from "./shared";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Workout = { workout_id: string; workout_name: string; focus?: string | null; visibility: "global" | "private" };
type Props = { open: boolean; onClose: () => void; userEmail: string; onAssigned: () => void };

export default function AssignWorkoutPanel({ open, onClose, userEmail, onAssigned }: Props) {
  const { data, error: loadError, isLoading } = useSWR<{ items: Workout[] }>(
    open ? "/api/admin/workouts/list?limit=100" : null, fetchJson, { revalidateOnFocus: false }
  );
  const [form, setForm] = useState(() => ({
    workout_id: "", recurring_day: "Monday", start_date: todayYMD(), end_date: todayYMD(), note: "",
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/admin/members/workouts/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, user_email: userEmail, note: form.note || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Failed (${res.status})`);
      setSuccess("Workout assigned.");
      setForm((f) => ({ ...f, workout_id: "", note: "" }));
      onAssigned();
    } catch (err: any) {
      setError(err?.message || "Failed to assign workout");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormPanel open={open} onClose={onClose} title="Assign workout" description={`Repeats weekly for ${userEmail}`}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Workout">
          <Select value={form.workout_id} onChange={set("workout_id")} required disabled={isLoading}>
            <option value="">{isLoading ? "Loading workouts…" : "Select a workout"}</option>
            {(data?.items || []).map((w) => (
              <option key={w.workout_id} value={w.workout_id}>
                {[w.workout_name, w.focus, w.visibility === "private" ? "Private" : null].filter(Boolean).join(" · ")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day">
          <Select value={form.recurring_day} onChange={set("recurring_day")}>
            {DAYS.map((day) => <option key={day}>{day}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date"><Input type="date" value={form.start_date} onChange={set("start_date")} required /></Field>
          <Field label="End date"><Input type="date" value={form.end_date} onChange={set("end_date")} required /></Field>
        </div>
        <Field label="Note (optional)"><Input value={form.note} onChange={set("note")} maxLength={2000} /></Field>
        <Notice error={loadError ? "Unable to load workouts." : error} success={success} />
        <Button type="submit" disabled={saving || !form.workout_id}>{saving ? "Assigning…" : "Assign workout"}</Button>
      </form>
    </FormPanel>
  );
}
