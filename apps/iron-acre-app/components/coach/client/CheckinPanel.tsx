import { useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FormPanel, Notice, Select, todayYMD } from "./shared";

// Downscale so photos stay within the API's 900 KB limit.
async function toDataUrl(file: File, maxSize = 1400, quality = 0.82) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Failed to process image");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

const EMPTY = {
  weight: "", body_fat_pct: "", energy_levels: "", stress_levels: "", averge_hours_of_sleep: "",
  calories_difficulty: "", weekly_goals_achieved: "", next_week_goals: "", notes: "",
};
const PHOTOS = [["front", "Front"], ["side", "Side"], ["back", "Back"]] as const;

type Props = { open: boolean; onClose: () => void; userEmail: string; onSaved: () => void };

export default function CheckinPanel({ open, onClose, userEmail, onSaved }: Props) {
  const [week, setWeek] = useState(todayYMD);
  const [form, setForm] = useState(EMPTY);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const hasContent = Object.values(form).some(Boolean) || Object.values(photos).some(Boolean);

  async function pick(side: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    try {
      const url = file ? await toDataUrl(file) : "";
      setPhotos((p) => ({ ...p, [side]: url }));
    } catch {
      setError("Failed to process image");
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const element = e.currentTarget;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const body: Record<string, unknown> = { user_email: userEmail };
      for (const [key, value] of Object.entries(form)) if (value) body[key] = value;
      if (form.weight) body.weight = Number(form.weight);
      if (form.weekly_goals_achieved) body.weekly_goals_achieved = form.weekly_goals_achieved === "yes";
      if (photos.front) body.progress_photo_front = photos.front;
      // Both spellings are stored because older screens read the plural keys.
      for (const side of ["side", "back"]) {
        if (photos[side]) body[`progress_photo_${side}`] = body[`progress_photos_${side}`] = photos[side];
      }
      const params = new URLSearchParams({ email: userEmail, week });
      const res = await fetch(`/api/admin/members/checkins/create?${params}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `Failed (${res.status})`);
      setSuccess("Check-in saved.");
      setForm(EMPTY);
      setPhotos({});
      element.reset();
      onSaved();
    } catch (err: any) {
      setError(err?.message || "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const text = (key: keyof typeof EMPTY, label: string, placeholder: string) => (
    <Field label={label}><Input value={form[key]} onChange={set(key)} placeholder={placeholder} /></Field>
  );

  return (
    <FormPanel open={open} onClose={onClose} title="Create check-in" description={`Weekly check-in for ${userEmail}`}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Week (any day)" className="col-span-2">
            <Input type="date" value={week} onChange={(e) => setWeek(e.target.value)} required />
          </Field>
          <Field label="Weight (kg)"><Input type="number" step="0.1" value={form.weight} onChange={set("weight")} /></Field>
          <Field label="Body fat (%)"><Input type="number" step="0.1" value={form.body_fat_pct} onChange={set("body_fat_pct")} /></Field>
          {text("energy_levels", "Energy", "Low / Medium / High")}
          {text("stress_levels", "Stress", "Low / Medium / High")}
          {text("averge_hours_of_sleep", "Avg sleep (hrs)", "e.g. 7.5")}
          {text("calories_difficulty", "Calories difficulty", "Easy / OK / Hard")}
          <Field label="Goals achieved?" className="col-span-2">
            <Select value={form.weekly_goals_achieved} onChange={set("weekly_goals_achieved")}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          </Field>
          <Field label="Next week goals" className="col-span-2">
            <Input value={form.next_week_goals} onChange={set("next_week_goals")} />
          </Field>
          <Field label="Notes" className="col-span-2">
            <Textarea rows={3} value={form.notes} onChange={set("notes")} />
          </Field>
          {PHOTOS.map(([side, label]) => (
            <Field key={side} label={`${label} photo`} className="col-span-2">
              <Input type="file" accept="image/*" onChange={(e) => pick(side, e)} />
            </Field>
          ))}
        </div>
        <Notice error={error} success={success} />
        <Button type="submit" disabled={saving || !week || !hasContent}>{saving ? "Saving…" : "Save check-in"}</Button>
      </form>
    </FormPanel>
  );
}
