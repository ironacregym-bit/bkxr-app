// pages/habits.tsx
"use client";

import Head from "next/head";
import { useRouter } from "next/router";
import { useSession, getSession } from "next-auth/react";
import type { GetServerSideProps, GetServerSidePropsContext } from "next";
import useSWR from "swr";
import { useEffect, useMemo, useState } from "react";
import BottomNav from "../components/BottomNav";
import PageIntro, { introActionClass } from "../components/iron-acre/PageIntro";

export const getServerSideProps: GetServerSideProps = async (
  context: GetServerSidePropsContext
) => {
  const session = await getSession(context);

  if (!session) {
    return {
      redirect: {
        destination: "/iron-acre/login",
        permanent: false,
      },
    };
  }

  return { props: {} };
};

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Failed to load habits");
  return response.json();
};

function formatYMD(d: Date) {
  const n = new Date(d);
  n.setHours(0, 0, 0, 0);
  return n.toISOString().slice(0, 10);
}

const HABITS: Array<{
  key: string;
  label: string;
  synonyms?: string[];
}> = [
  {
    key: "step_count",
    label: "7,000 Steps Completed",
    synonyms: ["steps"],
  },
  {
    key: "macros_filled",
    label: "Macros Logged Today",
  },
  {
    key: "assigned_workouts_completed",
    label: "Scheduled Workout Done",
    synonyms: ["workout_done"],
  },
  {
    key: "time_outside",
    label: "15 Minutes Outdoors",
  },
  {
    key: "2l_water",
    label: "2 Litres Of Water",
    synonyms: ["water"],
  },
];

function equalHabitState(
  a: Record<string, boolean>,
  b: Record<string, boolean>
) {
  const keys = new Set([
    ...Object.keys(a),
    ...Object.keys(b),
  ]);

  for (const k of keys) {
    if (Boolean(a[k]) !== Boolean(b[k])) {
      return false;
    }
  }

  return true;
}

function readBool(
  entry: any,
  primaryKey: string,
  synonyms: string[] = []
) {
  if (entry == null) return false;

  if (entry[primaryKey] != null) {
    return !!entry[primaryKey];
  }

  for (const s of synonyms) {
    if (entry[s] != null) {
      return !!entry[s];
    }
  }

  return false;
}

export default function HabitsPage() {
  useSession();

  const router = useRouter();

  const today = new Date();
  const date = formatYMD(today);

  const { data, error, isLoading, mutate } = useSWR(
    `/api/habits/logs?date=${encodeURIComponent(date)}`,
    fetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 30_000,
    }
  );

  const lastSaved: Record<string, boolean> = useMemo(() => {
    const src = data?.entry || {};

    const out: Record<string, boolean> = {};

    for (const h of HABITS) {
      out[h.key] = readBool(
        src,
        h.key,
        h.synonyms || []
      );
    }

    return out;
  }, [data]);

  const [form, setForm] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    setForm(lastSaved);
  }, [lastSaved]);

  const dirty = useMemo(
    () => !equalHabitState(form, lastSaved),
    [form, lastSaved]
  );

  const completedCount = useMemo(
    () =>
      HABITS.filter((h) => !!form[h.key]).length,
    [form]
  );

  const progressPct = Math.round(
    (completedCount / HABITS.length) * 100
  );

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  function onToggle(key: string) {
    setSaved(false);
    setSaveError(null);
    setForm((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  async function onSubmit(
    e: React.FormEvent
  ) {
    e.preventDefault();

    if (!dirty || saving || isLoading || error) return;

    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      const res = await fetch(
        `/api/habits/logs?date=${encodeURIComponent(
          date
        )}`,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify(form),
        }
      );

      if (!res.ok) {
        setSaveError("Couldn't save your habits. Please try again.");
        return;
      }

      const json = await res.json();
      if (!json?.entry) {
        setSaveError("Couldn't confirm your habits were saved. Please try again.");
        return;
      }

      await mutate(json, false);
      setSaved(true);
    } catch (err) {
      console.error("[habits] save failed", err);
      setSaveError("Couldn't save your habits. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Head>
        <title>
          Daily Habits • Iron Acre
        </title>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1"
        />
      </Head>

      <main
        className="container py-3"
        style={{
          color: "#fff",
          minHeight: "100vh",
          paddingBottom: "100px",
        }}
      >
        <PageIntro eyebrow="Your routine" title="Daily habits" description={`Complete the actions that support your training, recovery and nutrition. ${date}`}
          actions={<button type="button" className={introActionClass} onClick={() => router.back()}>Back</button>} />

        <section className="ia-tile ia-tile-pad mb-3">
          <div className="ia-stats-row">
            <div className="ia-stat">
              <div className="ia-stat-value">
                {completedCount}
              </div>

              <div className="ia-stat-label">
                Completed
              </div>
            </div>

            <div className="ia-stat">
              <div className="ia-stat-value">
                {HABITS.length -
                  completedCount}
              </div>

              <div className="ia-stat-label">
                Remaining
              </div>
            </div>

            <div className="ia-stat">
              <div className="ia-stat-value">
                {progressPct}%
              </div>

              <div className="ia-stat-label">
                Progress
              </div>
            </div>
          </div>
        </section>

        <form onSubmit={onSubmit}>
          <section className="ia-tile ia-tile-pad mb-3">
            {error ? (
              <div className="text-dim">
                Failed to load habits
              </div>
            ) : isLoading ? (
              <div className="text-dim">
                Loading habits...
              </div>
            ) : (
              HABITS.map((h) => (
                <button
                  key={h.key}
                  type="button"
                  aria-pressed={!!form[h.key]}
                  disabled={saving}
                  className={`ia-task-card ${
                    form[h.key]
                      ? "ia-task-card--highlight"
                      : ""
                  }`}
                  onClick={() =>
                    onToggle(h.key)
                  }
                  style={{
                    cursor: "pointer",
                    width: "100%",
                    textAlign: "left",
                  }}
                >
                  <div className="ia-task-card__main">
                    <div className="ia-task-card__title">
                      {h.label}
                    </div>

                    <div className="ia-task-card__subtitle">
                      {form[h.key] ? "Tap to mark as not done" : "Tap to mark as done"}
                    </div>
                  </div>

                  <div className="ia-task-card__aside">
                    <div
                      className={`ia-badge ${
                        form[h.key]
                          ? "ia-badge-neon"
                          : ""
                      }`}
                    >
                      {form[h.key]
                        ? "Done"
                        : "Not yet"}
                    </div>
                  </div>
                </button>
              ))
            )}
          </section>

          <button
            type="submit"
            className="ia-btn-primary w-100"
            disabled={!dirty || saving || isLoading || !!error}
          >
            <i className="fas fa-save me-2" />
            {saving ? "Saving habits..." : saved ? "Habits saved" : "Save habits"}
          </button>
          {saved && <p className="ia-inline-note-success mt-3" role="status">Your daily habits have been saved.</p>}
          {saveError && <p className="ia-inline-note-error mt-3" role="alert">{saveError}</p>}
        </form>
      </main>

      <BottomNav />
    </>
  );
}
