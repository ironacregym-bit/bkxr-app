// File: components/gym-create/GymCreateWorkoutForm.tsx
"use client";

import React, { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Plus } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { DayName, ExerciseRow, GymRound, SingleItem, SupersetItem } from "./GymCreateWorkout.constants";
import { DAYS } from "./GymCreateWorkout.constants";

import SingleExerciseEditor from "./SingleExerciseEditor";
import SupersetEditor from "./SupersetEditor";

type MemberRow = {
  email: string;
  name: string | null;
  membership_status: string | null;
  subscription_status: string | null;
  updated_at: string | null;
};

type MembersResp = {
  items?: MemberRow[];
  nextCursor?: string | null;
};

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load members");
  return response.json();
};
const inputClass = "min-h-11 !border-white/15 bg-[#111813] !px-3 text-white [color-scheme:dark] placeholder:text-[#899789]";
const selectClass = "min-h-11 w-full rounded-md border !border-white/15 bg-[#111813] !px-3 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300 disabled:opacity-50";

function normaliseEmail(v: string) {
  return String(v || "").trim().toLowerCase();
}

function formatMemberLabel(m: MemberRow) {
  const name = (m.name || "").trim();
  if (name) return `${name} • ${m.email}`;
  return m.email;
}

/* --------------------------------------------
   ✅ RoundSection MUST live at module scope
   -------------------------------------------- */
function RoundSection({
  title,
  roundKey,
  round,
  allowEmpty,
  basisOptions,
  exercises,
  onAddSingle,
  onAddSuperset,
  onUpdateSingle,
  onUpdateSuperset,
  onRemoveItem,
  onQuickAddSingle,
  onQuickAddSupersetSub,
}: {
  title: string;
  roundKey: "warmup" | "main" | "finisher";
  round: GymRound | null;
  allowEmpty?: boolean;
  basisOptions: string[];
  exercises: ExerciseRow[];
  onAddSingle: (round: "warmup" | "main" | "finisher") => void;
  onAddSuperset: (round: "warmup" | "main" | "finisher") => void;
  onUpdateSingle: (round: "warmup" | "main" | "finisher", idx: number, patch: Partial<SingleItem>) => void;
  onUpdateSuperset: (round: "warmup" | "main" | "finisher", idx: number, patch: Partial<SupersetItem>) => void;
  onRemoveItem: (round: "warmup" | "main" | "finisher", idx: number) => void;
  onQuickAddSingle: (round: "warmup" | "main" | "finisher", idx: number) => void;
  onQuickAddSupersetSub: (round: "warmup" | "main" | "finisher", idx: number, subIdx: number) => void;
}) {
  return (
    <section id={`round-${roundKey}`} className="!mb-4 rounded-3xl border !border-white/10 bg-[#1b231c] !p-4 [color-scheme:dark] sm:!p-5 [&_.form-control]:border-white/15 [&_.form-control]:bg-[#111813] [&_.form-control]:text-white [&_.form-select]:border-white/15 [&_.form-select]:bg-[#111813] [&_.form-select]:text-white [&_.form-select]:[appearance:auto] [&_.form-select]:[background-image:none]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="mb-1 text-lg font-bold text-white">{title}</h2>
          <p className="mb-0 text-sm text-[#b5c0b1]">{round?.items.length || 0} {(round?.items.length || 0) === 1 ? "item" : "items"}{allowEmpty ? " · optional" : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => onAddSingle(roundKey)} aria-label={`Add exercise to ${title}`} className="min-h-11 rounded-full bg-[#f17829] text-[#1b120c] hover:bg-[#ff9a51]">
            <Plus className="h-4 w-4" aria-hidden="true" /> Exercise
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onAddSuperset(roundKey)} aria-label={`Add superset to ${title}`} className="min-h-11 rounded-full border-white/20 text-white hover:bg-white/10">
            <Plus className="h-4 w-4" aria-hidden="true" /> Superset
          </Button>
        </div>
      </div>

      {!round?.items?.length ? (
        <div className="rounded-2xl border !border-dashed !border-white/15 !p-4 text-sm text-[#b5c0b1]">Add an exercise or superset to build this section.</div>
      ) : (
        round.items.map((it, idx) =>
          it.type === "Single" ? (
            <div key={(it as SingleItem).uid} className="mb-2">
              <SingleExerciseEditor
                value={it as SingleItem}
                exercises={exercises}
                basisOptions={basisOptions}
                onChange={(patch) => onUpdateSingle(roundKey, idx, patch)}
                onDelete={() => onRemoveItem(roundKey, idx)}
                onQuickAdd={() => onQuickAddSingle(roundKey, idx)}
              />
            </div>
          ) : (
            <div key={(it as SupersetItem).uid} className="mb-2">
              <SupersetEditor
                exercises={exercises}
                basisOptions={basisOptions}
                value={it as SupersetItem}
                onChange={(patch) => onUpdateSuperset(roundKey, idx, patch)}
                onDelete={() => onRemoveItem(roundKey, idx)}
                onQuickAddSub={(subIdx) => onQuickAddSupersetSub(roundKey, idx, subIdx)}
              />
            </div>
          )
        )
      )}
    </section>
  );
}

/* --------------------------------------------
   ✅ Main form component
   -------------------------------------------- */
export default function GymCreateWorkoutForm({
  isEdit,
  ownerEmail,
  basisOptions,
  exercises,
  meta,
  setMeta,
  warmup,
  main,
  finisher,
  onAddSingle,
  onAddSuperset,
  onUpdateSingle,
  onUpdateSuperset,
  onRemoveItem,
  onQuickAddSingle,
  onQuickAddSupersetSub,
  onSave,
  saving,
  msg,
}: {
  isEdit: boolean;
  ownerEmail: string;
  basisOptions: string[];
  exercises: ExerciseRow[];
  meta: {
    workout_name: string;
    focus: string;
    notes: string;
    video_url: string;
    visibility: "global" | "private";
    recurring: boolean;
    recurring_day: DayName;
    recurring_start: string;
    recurring_end: string;
    assigned_to: string;
  };
  setMeta: (patch: Partial<typeof meta>) => void;
  warmup: GymRound | null;
  main: GymRound;
  finisher: GymRound | null;
  onAddSingle: (round: "warmup" | "main" | "finisher") => void;
  onAddSuperset: (round: "warmup" | "main" | "finisher") => void;
  onUpdateSingle: (round: "warmup" | "main" | "finisher", idx: number, patch: Partial<SingleItem>) => void;
  onUpdateSuperset: (round: "warmup" | "main" | "finisher", idx: number, patch: Partial<SupersetItem>) => void;
  onRemoveItem: (round: "warmup" | "main" | "finisher", idx: number) => void;
  onQuickAddSingle: (round: "warmup" | "main" | "finisher", idx: number) => void;
  onQuickAddSupersetSub: (round: "warmup" | "main" | "finisher", idx: number, subIdx: number) => void;
  onSave: () => void;
  saving: boolean;
  msg: string | null;
}) {
  // Members list for assignment
  const { data: membersPage, error: membersError, mutate: mutateMembers } = useSWR<MembersResp>(
    meta.recurring ? "/api/admin/members/list?limit=80" : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 60_000 }
  );

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [membersQ, setMembersQ] = useState("");
  const [loadMoreError, setLoadMoreError] = useState("");

  useEffect(() => {
    if (!membersPage) return;
    const incoming = Array.isArray(membersPage.items) ? membersPage.items : [];
    setMembers(incoming);
    setNextCursor(typeof membersPage.nextCursor === "string" ? membersPage.nextCursor : null);
  }, [membersPage]);

  async function loadMoreMembers() {
    if (!nextCursor) return;
    const url = `/api/admin/members/list?limit=80&cursor=${encodeURIComponent(nextCursor)}`;
    setLoadMoreError("");
    try {
      const json: MembersResp = await fetcher(url);
      const incoming = Array.isArray(json?.items) ? json.items : [];
      const cursor = typeof json?.nextCursor === "string" ? json.nextCursor : null;

      setMembers((prev) => {
        const seen = new Set(prev.map((p) => p.email));
        const merged = [...prev];
        for (const m of incoming) {
          if (!m?.email) continue;
          if (seen.has(m.email)) continue;
          merged.push(m);
        }
        return merged;
      });
      setNextCursor(cursor);
    } catch {
      setLoadMoreError("Could not load more members. Try again.");
    }
  }

  const filteredMembers = useMemo(() => {
    const q = membersQ.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const name = String(m.name || "").toLowerCase();
      const email = String(m.email || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [members, membersQ]);

  // Default assigned_to to ownerEmail when recurring toggles on and it's empty
  useEffect(() => {
    if (!meta.recurring) return;
    if (meta.assigned_to && meta.assigned_to.trim()) return;
    setMeta({ assigned_to: normaliseEmail(ownerEmail) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.recurring]);

  const alertClass = msg?.toLowerCase().includes("fail") || msg?.toLowerCase().includes("error") ? "alert-danger" : "alert-info";

  return (
    <>
      <div className="mb-5 flex flex-wrap gap-2 text-sm">
        <a href="#workout-details" className="rounded-full border border-white/15 px-4 py-2 text-white hover:bg-white/10">Details</a>
        <a href="#round-main" className="rounded-full border border-white/15 px-4 py-2 text-white hover:bg-white/10">Main set</a>
        <a href="#assignment" className="rounded-full border border-white/15 px-4 py-2 text-white hover:bg-white/10">Schedule</a>
      </div>
      {msg ? <div role="status" className={`alert ${alertClass} mt-3`}>{msg}</div> : null}

      <section id="workout-details" className="!mb-4 rounded-3xl border !border-white/10 bg-[#1b231c] !p-4 sm:!p-5">
        <h2 className="mb-1 text-lg font-bold text-white">Workout details</h2>
        <p className="mb-4 text-sm text-[#b5c0b1]">Give your session a name. You can add the other details whenever you&apos;re ready.</p>
        <div className="row g-2">
          <div className="col-md-6">
            <label htmlFor="workout-name" className="form-label">Workout name</label>
            <Input id="workout-name" className={inputClass} placeholder="e.g. Full body strength" value={meta.workout_name} onChange={(e) => setMeta({ workout_name: e.target.value })} />
          </div>

          <div className="col-md-3">
            <label htmlFor="workout-visibility" className="form-label">Visibility</label>
            <select id="workout-visibility" className={selectClass} value={meta.visibility} onChange={(e) => setMeta({ visibility: e.target.value === "private" ? "private" : "global" })}>
              <option value="global">Global</option>
              <option value="private">Private</option>
            </select>
            <div className="text-dim small mt-1">
              Private workouts are owned by <span style={{ color: "var(--ia-neon)" }}>{normaliseEmail(ownerEmail)}</span>
            </div>
          </div>

          <div className="col-md-3">
            <label htmlFor="workout-focus" className="form-label">Focus</label>
            <Input id="workout-focus" className={inputClass} placeholder="e.g. Strength" value={meta.focus} onChange={(e) => setMeta({ focus: e.target.value })} />
          </div>

          <div className="col-12">
            <label htmlFor="workout-notes" className="form-label">Notes</label>
            <Textarea id="workout-notes" className={inputClass} value={meta.notes} onChange={(e) => setMeta({ notes: e.target.value })} rows={3} />
          </div>

          <div className="col-md-6">
            <label htmlFor="workout-video" className="form-label">Video URL</label>
            <Input id="workout-video" className={inputClass} value={meta.video_url} onChange={(e) => setMeta({ video_url: e.target.value })} />
          </div>

          <div className="col-12 text-dim small">
            Tracked basis exercises: <span style={{ color: "var(--ia-neon)" }}>{basisOptions.length}</span>
          </div>
        </div>
      </section>

      <section id="assignment" className="!mb-4 rounded-3xl border !border-white/10 bg-[#1b231c] !p-4 sm:!p-5">
        <h2 className="mb-1 text-lg font-bold text-white">Assignment &amp; recurrence</h2>
        <p className="mb-4 text-sm text-[#b5c0b1]">Optional: assign this workout on a weekly schedule.</p>

        <div className="row g-2">
          <div className="col-12 col-md-4">
            <div className="form-check form-switch">
              <input
                id="workout-recurring"
                className="form-check-input"
                type="checkbox"
                checked={meta.recurring}
                onChange={(e) => setMeta({ recurring: e.target.checked })}
              />
              <label htmlFor="workout-recurring" className="form-check-label">Recurring (weekly)</label>
            </div>
            <div className="text-dim small mt-1">Turn on to assign this workout to a member on a weekly schedule.</div>
          </div>

          {meta.recurring && <>
          <div className="col-12 col-md-4">
            <label htmlFor="workout-assignee" className="form-label">Assigned to</label>

            <Input
              id="workout-assignee"
              className={inputClass}
              value={meta.assigned_to}
              onChange={(e) => setMeta({ assigned_to: normaliseEmail(e.target.value) })}
              list="ia-member-datalist"
              placeholder="Start typing a name or email…"
            />

            <datalist id="ia-member-datalist">
              {filteredMembers.slice(0, 60).map((m) => (
                <option key={m.email} value={m.email}>
                  {formatMemberLabel(m)}
                </option>
              ))}
            </datalist>

              <div className="d-flex align-items-center justify-content-between mt-2">
                <Input
                  className={inputClass}
                  aria-label="Filter members"
                  style={{ maxWidth: 240 }}
                  value={membersQ}
                  onChange={(e) => setMembersQ(e.target.value)}
                  placeholder="Filter members…"
                />
                <button type="button" className="ia-btn ia-btn-outline" onClick={loadMoreMembers} disabled={!nextCursor}>
                  {membersError ? "Unavailable" : !membersPage ? "Loading…" : nextCursor ? "Load more" : "All loaded"}
                </button>
              </div>
            {membersError && <p role="status" className="mt-2 text-sm text-amber-200">Member suggestions unavailable. <button type="button" className="underline" onClick={() => void mutateMembers()}>Retry</button> or enter an email.</p>}
            {loadMoreError && <p role="status" className="mt-2 text-sm text-amber-200">{loadMoreError}</p>}
          </div>

          <div className="col-12 col-md-4">
            <label htmlFor="workout-day" className="form-label">Day</label>
            <select
              id="workout-day"
              className={selectClass}
              value={meta.recurring_day}
              onChange={(e) => setMeta({ recurring_day: e.target.value as DayName })}
            >
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

              <div className="col-12 col-md-6">
                <label htmlFor="workout-start" className="form-label">Start date</label>
                <Input
                  id="workout-start"
                  className={inputClass}
                  type="date"
                  value={meta.recurring_start || ""}
                  onChange={(e) => setMeta({ recurring_start: e.target.value })}
                />
              </div>

              <div className="col-12 col-md-6">
                <label htmlFor="workout-end" className="form-label">End date</label>
                <Input
                  id="workout-end"
                  className={inputClass}
                  type="date"
                  value={meta.recurring_end || ""}
                  onChange={(e) => setMeta({ recurring_end: e.target.value })}
                />
              </div>

              <div className="col-12 text-dim small">
                Tip: set an end date for 12-week blocks so programs don’t run forever.
              </div>
          </>}
        </div>
      </section>

      <RoundSection
        title="Warm up"
        roundKey="warmup"
        round={warmup}
        basisOptions={basisOptions}
        exercises={exercises}
        onAddSingle={onAddSingle}
        onAddSuperset={onAddSuperset}
        onUpdateSingle={onUpdateSingle}
        onUpdateSuperset={onUpdateSuperset}
        onRemoveItem={onRemoveItem}
        onQuickAddSingle={onQuickAddSingle}
        onQuickAddSupersetSub={onQuickAddSupersetSub}
      />

      <RoundSection
        title="Main set"
        roundKey="main"
        round={main}
        basisOptions={basisOptions}
        exercises={exercises}
        onAddSingle={onAddSingle}
        onAddSuperset={onAddSuperset}
        onUpdateSingle={onUpdateSingle}
        onUpdateSuperset={onUpdateSuperset}
        onRemoveItem={onRemoveItem}
        onQuickAddSingle={onQuickAddSingle}
        onQuickAddSupersetSub={onQuickAddSupersetSub}
      />

      <RoundSection
        title="Finisher"
        roundKey="finisher"
        round={finisher}
        allowEmpty
        basisOptions={basisOptions}
        exercises={exercises}
        onAddSingle={onAddSingle}
        onAddSuperset={onAddSuperset}
        onUpdateSingle={onUpdateSingle}
        onUpdateSuperset={onUpdateSuperset}
        onRemoveItem={onRemoveItem}
        onQuickAddSingle={onQuickAddSingle}
        onQuickAddSupersetSub={onQuickAddSupersetSub}
      />

      <Button type="button" className="mt-2 min-h-12 w-full rounded-full bg-[#f17829] text-[#1b120c] hover:bg-[#ff9a51]" onClick={onSave} disabled={saving}>
        {saving ? "Saving…" : isEdit ? "Save changes" : "Create gym workout"}
      </Button>
    </>
  );
}
