// File: pages/admin/workouts/gym-create.tsx

import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { useEffect, useMemo, useState } from "react";
import BottomNav from "../../../components/BottomNav";
import GymCreateWorkout from "../../../components/gym-create/GymCreateWorkout";
import type {
  AdminWorkoutFetch,
  StrengthExercisesResp,
} from "../../../components/gym-create/GymCreateWorkout.constants";

type ExerciseRow = { id: string; exercise_name: string; type?: string };

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load workout data");
  return response.json();
};

function normaliseEditId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim();
}

function normaliseExercisesPayload(raw: any): ExerciseRow[] {
  const arr =
    (Array.isArray(raw?.exercises) && raw.exercises) ||
    (Array.isArray(raw?.items) && raw.items) ||
    (Array.isArray(raw?.results) && raw.results) ||
    (Array.isArray(raw?.data) && raw.data) ||
    [];

  const mapped: ExerciseRow[] = arr
    .map((x: any) => {
      const id = String(x?.id || x?._id || x?.exercise_id || x?.slug || x?.name || "").trim();
      const exercise_name = String(x?.exercise_name || x?.name || x?.title || "").trim();
      const type = x?.type ? String(x.type) : undefined;
      if (!id || !exercise_name) return null;
      return { id, exercise_name, type };
    })
    .filter(Boolean) as ExerciseRow[];

  const seen = new Set<string>();
  const deduped: ExerciseRow[] = [];
  for (const ex of mapped) {
    if (seen.has(ex.id)) continue;
    seen.add(ex.id);
    deduped.push(ex);
  }
  return deduped;
}

export default function GymCreateWorkoutPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const ownerEmail = (session?.user?.email || "").toLowerCase();
  const role = (session?.user as any)?.role || "user";

  const editIdRaw = (router.query.edit as string) || (router.query.id as string) || "";
  const editId = normaliseEditId(editIdRaw);
  const isEdit = Boolean(editId);

  const { data: exData, error: exercisesError, mutate: mutateExercises } = useSWR("/api/exercises?limit=1000", fetcher, {
    revalidateOnFocus: false,
  });

  const exercises: ExerciseRow[] = useMemo(() => normaliseExercisesPayload(exData), [exData]);

  const { data: strengthList, error: strengthError, mutate: mutateStrength } = useSWR<StrengthExercisesResp>("/api/strength/exercises/list", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
  });

  const basisOptions = useMemo(() => (Array.isArray(strengthList?.names) ? strengthList!.names : []), [
    strengthList?.names,
  ]);

  const workoutKey = isEdit ? `/api/workouts/admin/${encodeURIComponent(editId)}` : null;
  const { data: workoutResp, error: workoutErr } = useSWR<AdminWorkoutFetch>(workoutKey, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
  });

  const [initialWorkout, setInitialWorkout] = useState<AdminWorkoutFetch | null>(null);
  const [initialWorkoutError, setInitialWorkoutError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEdit) {
      setInitialWorkout(null);
      setInitialWorkoutError(null);
      return;
    }

    if (workoutResp && !initialWorkout) {
      // Freeze the first loaded workout snapshot so the form doesn't re-initialise
      // if SWR revalidates or returns a new object reference.
      setInitialWorkout(workoutResp);
    }

    if (workoutErr) {
      setInitialWorkoutError(String((workoutErr as any)?.message || workoutErr));
    }
  }, [isEdit, workoutResp, workoutErr, initialWorkout]);

  if (status === "loading") {
    return (
      <div className="container py-4 text-white">
        <div className="ia-tile ia-tile-pad">
          <div className="text-dim">Checking access…</div>
        </div>
      </div>
    );
  }

  if (!session || (role !== "admin" && role !== "gym")) {
    return (
      <div className="container py-4 text-white">
        <div className="ia-tile ia-tile-pad">
          <div className="ia-page-title">Access denied</div>
          <div className="ia-page-subtitle">You do not have permission to view this page.</div>
          <div className="mt-3">
            <Link href="/admin" className="ia-btn ia-btn-outline">
              Back to admin
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>{isEdit ? "Edit Gym Workout • Admin" : "Create Gym Workout • Admin"}</title>
      </Head>

      <main className="mx-auto max-w-4xl !px-4 pb-8 !pt-5 text-white sm:!px-6">
        <Link href="/admin" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#ffb47c] hover:underline">← Back to admin</Link>
        <header className="mb-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#ffb47c]">Coaching / Workout builder</p>
          <h1 className="mb-0 text-3xl font-bold tracking-tight">{isEdit ? "Edit gym workout" : "Create gym workout"}</h1>
          <p className="mb-0 mt-2 text-sm text-[#b5c0b1]">
            {isEdit ? "Update the session and its schedule." : "Start with a name, then add exercises and supersets."}
          </p>
        </header>

        {(exercisesError || strengthError) && (
          <div role="status" className="mb-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 !p-4 text-sm text-amber-100">
            {exercisesError ? "The exercise library couldn’t be loaded. " : ""}
            {strengthError ? "Tracked strength exercises couldn’t be loaded. " : ""}
            <button type="button" className="underline" onClick={() => { void mutateExercises(); void mutateStrength(); }}>Try again</button>
          </div>
        )}
        {isEdit && !initialWorkout ? (
          <section className="rounded-3xl border border-white/10 bg-[#1b231c] !p-5">
            {initialWorkoutError ? (
              <p role="alert" className="mb-0 text-sm text-amber-200">Couldn&apos;t load this workout. Return to the workout list and try again.</p>
            ) : <p className="mb-0 text-sm text-[#b5c0b1]">Loading workout…</p>}
          </section>
        ) : (
          <GymCreateWorkout
            isEdit={isEdit}
            editId={editId}
            ownerEmail={ownerEmail}
            exercises={exercises}
            basisOptions={basisOptions}
            initialWorkout={initialWorkout}
            initialWorkoutError={initialWorkoutError}
            onExercisesCreated={() => mutateExercises()}
            onDone={(workoutId) => router.push(`/admin/workouts/${workoutId}`)}
          />
        )}
      </main>

      <BottomNav />
    </>
  );
}
