// components/iron-acre/IronAcreWorkoutCard.tsx
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, Dumbbell } from "lucide-react";

type WorkoutItem =
  | {
      type: "Single";
      exercise_id: string;
      exercise_name?: string;
      sets?: number | null;
      reps?: string | null;
    }
  | {
      type: "Superset";
      items: {
        exercise_id: string;
        exercise_name?: string;
        reps?: string | null;
      }[];
      sets?: number | null;
    };

type Round = {
  name: string;
  order: number;
  items: WorkoutItem[];
};

type Workout = {
  workout_id: string;
  workout_name: string;
  focus?: string | null;
  notes?: string | null;
  warmup?: Round | null;
  main: Round;
  finisher?: Round | null;
};

type SimpleWorkoutRef = {
  id: string;
  name?: string;
  order?: number;
  programId?: string;
};

type DayOverview = {
  dateKey: string;
  hasWorkout?: boolean;
  workoutDone?: boolean;
  workoutIds?: string[];
  programmedWorkouts?: SimpleWorkoutRef[];
  hasRecurringToday?: boolean;
  recurringWorkouts: SimpleWorkoutRef[];
  recurringDone: boolean;
  optionalWorkouts?: SimpleWorkoutRef[];
};

type WeeklyTotals = {
  totalTasks: number;
  completedTasks: number;
  totalWorkoutsCompleted: number;
  totalWorkoutTime: number;
  totalCaloriesBurned: number;
};

type WeekRow = {
  ymd: string;
  day: string;
  workouts: SimpleWorkoutRef[];
  done: boolean;
};

type WeekRows = {
  pending: WeekRow[];
  completed: WeekRow[];
};

type IronAcreWorkoutCardProps = {
  title: string;
  workout: Workout | null;
  workoutId: string;
  done: boolean;
  durationMinutes?: number | null;
  dateKey: string;
  weekDays: DayOverview[];
  weekStartYMD: string;
  weekEndYMD: string;
  weeklyTotals?: WeeklyTotals;
  hasWorkoutToday: boolean;
};

function flattenExercisesWithReps(workout?: Workout | null): Array<{ name: string; reps?: string | null }> {
  if (!workout) return [];

  const rounds: Round[] = [];
  if (workout.warmup) rounds.push(workout.warmup);
  if (workout.main) rounds.push(workout.main);
  if (workout.finisher) rounds.push(workout.finisher);

  const out: Array<{ name: string; reps?: string | null }> = [];

  for (const round of rounds) {
    for (const item of round.items || []) {
      if (item.type === "Single") {
        out.push({
          name: item.exercise_name || item.exercise_id,
          reps: item.reps ?? null,
        });
      } else {
        for (const supersetItem of item.items || []) {
          out.push({
            name: supersetItem.exercise_name || supersetItem.exercise_id,
            reps: supersetItem.reps ?? null,
          });
        }
      }
    }
  }

  return out;
}

function estimateSets(workout?: Workout | null): number {
  if (!workout) return 0;

  const rounds: Round[] = [];
  if (workout.warmup) rounds.push(workout.warmup);
  if (workout.main) rounds.push(workout.main);
  if (workout.finisher) rounds.push(workout.finisher);

  let total = 0;

  for (const round of rounds) {
    for (const item of round.items || []) {
      if (item.type === "Single") {
        total += Number(item.sets ?? 3);
      } else {
        total += Number(item.sets ?? 3) * (item.items?.length || 1);
      }
    }
  }

  return total;
}

function dayLabelFromYMD(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`);
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

function formatWeekDate(ymd: string): string {
  const date = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(date.getTime()) ? ymd : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function refsFromIds(ids: string[]): SimpleWorkoutRef[] {
  return (ids || []).map((id) => ({ id: String(id) }));
}

function workoutsForWeekDay(day: DayOverview): SimpleWorkoutRef[] {
  const recurring = day.recurringWorkouts || [];
  if (recurring.length) return recurring;

  const programmed = day.programmedWorkouts || [];
  if (programmed.length) return programmed;

  const optional = day.optionalWorkouts || [];
  if (optional.length) return optional;

  const ids = day.workoutIds || [];
  if (ids.length) return refsFromIds(ids);

  return [];
}

function doneForWeekDay(day: DayOverview): boolean {
  const recurring = day.recurringWorkouts || [];
  if (recurring.length) return Boolean(day.recurringDone);

  const programmed = day.programmedWorkouts || [];
  if (programmed.length) return Boolean(day.workoutDone);

  const ids = day.workoutIds || [];
  if (ids.length) return Boolean(day.workoutDone);

  const optional = day.optionalWorkouts || [];
  if (optional.length) return Boolean(day.workoutDone);

  return false;
}

function buildWeekRows(
  weekDays: DayOverview[],
  dateKey: string,
  activeWorkoutId: string,
  done: boolean
): WeekRows {
  const rows: WeekRow[] = (weekDays || [])
    .map((day) => {
      const workouts = workoutsForWeekDay(day);
      const rowDone = day.dateKey === dateKey ? Boolean(done) : doneForWeekDay(day);

      const filtered = workouts.filter((workoutRef) => {
        const isToday = day.dateKey === dateKey;
        const isSameWorkout = Boolean(activeWorkoutId) && workoutRef.id === activeWorkoutId;

        if (isToday && isSameWorkout && !rowDone) return false;
        return true;
      });

      return {
        ymd: day.dateKey,
        day: dayLabelFromYMD(day.dateKey),
        workouts: filtered,
        done: rowDone,
      };
    })
    .filter((row) => row.workouts.length > 0);

  return {
    pending: rows.filter((row) => !row.done),
    completed: rows.filter((row) => row.done),
  };
}

export default function IronAcreWorkoutCard({
  title,
  workout,
  workoutId,
  done,
  durationMinutes,
  dateKey,
  weekDays,
  weekStartYMD,
  weekEndYMD,
  weeklyTotals,
  hasWorkoutToday,
}: IronAcreWorkoutCardProps) {
  const todaysDay = useMemo(() => {
    return (weekDays || []).find((day) => day.dateKey === dateKey);
  }, [weekDays, dateKey]);

  const todaysRefs = useMemo(() => {
    return todaysDay ? workoutsForWeekDay(todaysDay) : [];
  }, [todaysDay]);

  const resolvedWorkoutId = useMemo(() => {
    if (todaysRefs.length > 0) {
      return String(todaysRefs[0]?.id || "");
    }
    return String(workoutId || "");
  }, [todaysRefs, workoutId]);

  const resolvedWorkout = useMemo(() => {
    if (!workout) return null;
    if (!resolvedWorkoutId) return null;

    return String(workout.workout_id || "") === String(resolvedWorkoutId) ? workout : null;
  }, [workout, resolvedWorkoutId]);

  const resolvedHasWorkoutToday = useMemo(() => {
    if (todaysRefs.length > 0) return true;
    return hasWorkoutToday;
  }, [todaysRefs, hasWorkoutToday]);

  const flat = useMemo(() => flattenExercisesWithReps(resolvedWorkout), [resolvedWorkout]);
  const exCount = flat.length;
  const setCount = useMemo(() => estimateSets(resolvedWorkout), [resolvedWorkout]);

  const [showWeek, setShowWeek] = useState(false);

  const weekRows = useMemo(() => {
    return buildWeekRows(weekDays, dateKey, resolvedWorkoutId, done);
  }, [weekDays, dateKey, resolvedWorkoutId, done]);

  const startHref = resolvedWorkoutId
    ? `/gymworkout/${encodeURIComponent(resolvedWorkoutId)}?date=${encodeURIComponent(dateKey)}`
    : "#";

  const titleText =
    todaysRefs?.[0]?.name ||
    resolvedWorkout?.workout_name ||
    title ||
    "Gym session";

  const subtitleText = (
    resolvedWorkout?.focus ||
    resolvedWorkout?.notes ||
    "Get today’s session done and keep the week moving."
  ).toString();

  return (
    <section className="!mb-4 overflow-hidden rounded-3xl border !border-[#d46a22]/30 bg-[#222a20] !p-5 shadow-[0_16px_40px_rgba(0,0,0,0.16)] sm:!p-6">
      <div className="!mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#ffb47c]">
          <Dumbbell className="h-4 w-4" aria-hidden="true" />
          Today&apos;s workout
        </div>
        <button type="button" onClick={() => setShowWeek((v) => !v)}
          aria-expanded={showWeek} aria-controls="workout-week"
          className="inline-flex min-h-11 items-center gap-2 rounded-full border !border-white/15 px-4 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300">
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
          {showWeek ? "Hide week" : "This week"}
        </button>
      </div>

      {!resolvedHasWorkoutToday ? (
        <>
          <h2 className="text-xl font-bold text-white">No workout scheduled today</h2>
          <p className="mb-0 mt-2 text-sm text-[#bdc8b9]">Take a rest day or explore your training options.</p>
          <Link href="/workout" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#f17829] px-5 text-sm font-bold text-[#1b120c] hover:bg-[#ff9a51]">
            Explore workouts <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="mb-0 text-2xl font-bold tracking-tight text-white sm:text-3xl">{titleText}</h2>

            {done ? (
              <span className="ia-badge ia-badge-neon d-inline-flex align-items-center gap-1">
                <i className="fas fa-check" />
                Completed
              </span>
            ) : null}
          </div>

          <p className="mb-0 mt-2 text-sm leading-6 text-[#bdc8b9]">{subtitleText}</p>

          <div className="!mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-black/20 !p-3">
            <div><div className="text-lg font-bold text-white">{exCount || "—"}</div><div className="text-xs text-[#b5c0b1]">Exercises</div></div>
            <div><div className="text-lg font-bold text-white">{setCount || "—"}</div><div className="text-xs text-[#b5c0b1]">Approx. sets</div></div>
            <div><div className="text-lg font-bold text-white">{durationMinutes != null ? `${durationMinutes} min` : "—"}</div><div className="text-xs text-[#b5c0b1]">Logged time</div></div>
          </div>

          <div className="mt-3">
            {resolvedWorkoutId ? (
              <Link href={startHref} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#f17829] px-5 text-sm font-bold text-[#1b120c] hover:bg-[#ff9a51] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300">
                {done ? "View session" : "Start workout"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : <p className="text-sm text-[#bdc8b9]">Workout details are unavailable.</p>}

            <div className="text-dim small mt-2">
              {weekStartYMD && weekEndYMD ? `Week of ${formatWeekDate(weekStartYMD)} – ${formatWeekDate(weekEndYMD)}` : "This week"}
              {weeklyTotals?.completedTasks != null && weeklyTotals?.totalTasks != null ? (
                <span> • {weeklyTotals.completedTasks}/{weeklyTotals.totalTasks} tasks</span>
              ) : null}
            </div>
          </div>
        </>
      )}

      {showWeek ? (
        <div
          id="workout-week"
          className="mt-3"
          style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 10 }}
        >
          {weekRows.pending.length > 0 ? (
            <>
              <div className="text-dim small mb-2">Pending</div>

              {weekRows.pending.map((row) => (
                <div key={`pending-${row.ymd}`} style={{ marginBottom: 10 }}>
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div className="fw-semibold">
                      {row.day} <span className="text-dim">({row.ymd})</span>
                    </div>
                    <span className="ia-badge">{row.workouts.length} to do</span>
                  </div>

                  <div className="d-flex flex-column" style={{ gap: 8 }}>
                    {row.workouts.map((workoutRef) => {
                      const href = `/gymworkout/${encodeURIComponent(workoutRef.id)}?date=${encodeURIComponent(row.ymd)}`;

                      return (
                        <Link key={`${row.ymd}-${workoutRef.id}`} href={href} className="ia-link">
                          <div
                            style={{
                              padding: "10px 12px",
                              borderRadius: 14,
                              background: "rgba(255,255,255,0.05)",
                              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.04)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                            }}
                          >
                            <div className="text-truncate" style={{ minWidth: 0 }}>
                              <div className="fw-semibold text-truncate">
                                {workoutRef.name || "Gym session"}
                              </div>
                              {!workoutRef.name ? (
                                <div className="text-dim small text-truncate">{workoutRef.id}</div>
                              ) : null}
                            </div>
                            <i className="fas fa-chevron-right text-dim" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {weekRows.completed.length > 0 ? (
            <>
              <div
                className="text-dim small mb-2"
                style={{ marginTop: weekRows.pending.length ? 6 : 0 }}
              >
                Completed
              </div>

              {weekRows.completed.map((row) => (
                <div key={`done-${row.ymd}`} style={{ marginBottom: 10 }}>
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <div className="fw-semibold">
                      {row.day} <span className="text-dim">({row.ymd})</span>
                    </div>
                    <span className="ia-badge ia-badge-neon d-inline-flex align-items-center gap-1">
                      <i className="fas fa-check" />
                      Completed
                    </span>
                  </div>

                  <div className="d-flex flex-column" style={{ gap: 8 }}>
                    {row.workouts.map((workoutRef) => {
                      const href = `/gymworkout/${encodeURIComponent(workoutRef.id)}?date=${encodeURIComponent(row.ymd)}`;

                      return (
                        <Link key={`${row.ymd}-${workoutRef.id}`} href={href} className="ia-link">
                          <div
                            style={{
                              padding: "10px 12px",
                              borderRadius: 14,
                              background: "rgba(255,255,255,0.05)",
                              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.04)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                            }}
                          >
                            <div className="text-truncate" style={{ minWidth: 0 }}>
                              <div className="fw-semibold text-truncate">
                                {workoutRef.name || "Gym session"}
                              </div>
                              {!workoutRef.name ? (
                                <div className="text-dim small text-truncate">{workoutRef.id}</div>
                              ) : null}
                            </div>
                            <i className="fas fa-chevron-right text-dim" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {weekRows.pending.length === 0 && weekRows.completed.length === 0 ? (
            <div className="text-dim small">No workouts found for this week.</div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
