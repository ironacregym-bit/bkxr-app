// File: components/gym-create/ExerciseSelect.tsx
"use client";

import React, { useId, useMemo, useState } from "react";

type ExerciseRow = { id: string; exercise_name: string; type?: string };

type Props = {
  exercises: ExerciseRow[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  onQuickAdd: () => void;
  enableSearch?: boolean;
};

export function filterExercises(exercises: ExerciseRow[], query: string, selectedId: string): ExerciseRow[] {
  const normalised = query.trim().toLowerCase();
  if (!normalised) return exercises;
  return exercises.filter((exercise) =>
    exercise.id === selectedId ||
    exercise.exercise_name.toLowerCase().includes(normalised) ||
    String(exercise.type || "").toLowerCase().includes(normalised)
  );
}

export default function ExerciseSelect({
  exercises,
  value,
  onChange,
  label = "Exercise",
  onQuickAdd,
  enableSearch = true,
}: Props) {
  const [q, setQ] = useState("");
  const selectId = useId();

  const filtered = useMemo(() => {
    if (!enableSearch) return exercises;
    return filterExercises(exercises, q, value);
  }, [exercises, q, enableSearch, value]);

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex-fill">
        <label htmlFor={selectId} className="form-label">{label}</label>

        {enableSearch ? (
          <input
            className="form-control mb-2"
            aria-label={`Search ${label.toLowerCase()} options`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search exercises…"
          />
        ) : null}

        <select id={selectId} className="form-select" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{exercises.length ? "— Select —" : "No exercises loaded"}</option>
          {filtered.map((e) => (
            <option key={e.id} value={e.id}>
              {e.exercise_name} {e.type ? `• ${e.type}` : ""}
            </option>
          ))}
        </select>

        <div className="text-dim small mt-1">
          {exercises.length ? `${filtered.length}/${exercises.length} shown` : "No exercises available yet. You can add one below."}
        </div>
      </div>

      <button
        type="button"
        className="ia-btn ia-btn-outline"
        onClick={onQuickAdd}
        title="Quick add exercise"
        style={{ whiteSpace: "nowrap" }}
      >
        ＋ Quick add
      </button>
    </div>
  );
}
