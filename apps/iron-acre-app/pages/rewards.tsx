import Head from "next/head";
import { useEffect, useRef, useState } from "react";
import { signIn, useSession } from "next-auth/react";
import useSWR from "swr";
import BottomNav from "../components/BottomNav";
import PageIntro from "../components/iron-acre/PageIntro";

type Rewards = {
  score: { points: number; monthlyPoints: number; streak: number; bestStreak: number; month: string; monthlyHistory: { month: string; points: number }[] };
  optedIn: boolean;
  displayName: string;
  entries: { id: string; displayName: string; monthlyPoints: number; updatedAt: string }[];
};
const fetcher = async (url: string) => {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Unable to load rewards");
  return body as Rewards;
};

export default function RewardsPage() {
  const { data: session, status } = useSession();
  const email = session?.user?.email?.trim().toLowerCase();
  const { data, error, mutate } = useSWR(
    status === "authenticated" && email ? ["/api/community/rewards", email] : null,
    ([url]) => fetcher(url)
  );
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const refreshed = useRef<string | null>(null);

  async function update(body: { action: "join"; displayName: string } | { action: "leave" | "refresh" }) {
    setBusy(true);
    setFailure("");
    try {
      const response = await fetch("/api/community/rewards", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to update leaderboard");
      await mutate();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Unable to update leaderboard");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!email || status !== "authenticated") {
      refreshed.current = null;
    } else if (data?.optedIn && refreshed.current !== email) {
      refreshed.current = email;
      void update({ action: "refresh" });
    }
  // Refresh once when an opted-in member opens the page, not on every revalidation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.optedIn, email, status]);

  return <>
    <Head><title>Rewards · Iron Acre Gym</title></Head>
    <main className="container py-3">
      <PageIntro eyebrow="Your consistency" title="Rewards" description="One point for each day you log a workout. Keep showing up." />
      {status === "loading" && <p>Checking sign-in…</p>}
      {status === "unauthenticated" && <p>Sign in to see your own scores and the leaderboard. <button type="button" className="ia-btn ia-btn-primary" onClick={() => void signIn()}>Sign in</button></p>}
      {error && <p role="alert">{error.message}</p>}
      {status === "authenticated" && !data && !error && <p>Loading rewards…</p>}
        <div className="grid grid-cols-2 gap-3 mb-4">
          {([["Day streak", data?.score.streak], ["This month", data?.score.monthlyPoints], ["Total points", data?.score.points], ["Best streak", data?.score.bestStreak]] as const).map(([label, value]) =>
            <section key={label} className="ia-tile ia-tile-pad"><p className="text-sm text-dim">{label}</p><p className="text-3xl font-bold text-[#ff9a54]">{value ?? "—"}</p></section>
          )}
        </div>
        <p className="text-dim text-sm">Points count logged workout days in UK time from the launch of this rewards system. Previous unverified records are not included.</p>
        <section className="ia-tile ia-tile-pad mt-4">
          <h2 className="text-xl font-bold">Monthly performance</h2>
          <div className="grid gap-3 mt-4">
            {data?.score.monthlyHistory.map((month) => <div key={month.month} className="flex items-center gap-3">
              <span className="w-16 text-sm text-dim">{month.month}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full rounded-full bg-[#ff8a2a]" style={{ width: `${(month.points / 31) * 100}%` }} />
              </span>
              <span className="w-12 text-right text-sm">{month.points} days</span>
            </div>)}
          </div>
        </section>
        <section className="ia-tile ia-tile-pad mt-4">
          <h2 className="text-xl font-bold">Monthly leaderboard</h2>
          <p className="text-dim text-sm">Opt in to share your chosen display name and monthly points with signed-in users. Scores refresh when members open this page or update their score.</p>
          {failure && <p role="alert">{failure}</p>}
          {data && (data.optedIn ? <div className="flex flex-wrap gap-2 my-3">
            <button type="button" className="ia-btn ia-btn-primary" disabled={busy} onClick={() => update({ action: "refresh" })}>Refresh my score</button>
            <button type="button" className="ia-btn" disabled={busy} onClick={() => update({ action: "leave" })}>Leave leaderboard</button>
          </div> : <form className="grid gap-2 my-3" onSubmit={(event) => { event.preventDefault(); void update({ action: "join", displayName: name }); }}>
            <label htmlFor="leaderboard-name">Public display name</label>
            <input id="leaderboard-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required className="rounded-xl border border-white/20 bg-black/20 p-3 text-white" />
            <button className="ia-btn ia-btn-primary" disabled={busy || !name.trim()}>Join leaderboard</button>
          </form>)}
          {data && (data.entries.length === 0 ? <p>No scores shared this month yet.</p> : <ol className="grid gap-2 mt-4">
            {data.entries.map((entry, index) => <li key={entry.id} className="flex justify-between gap-3 rounded-xl bg-white/5 p-3">
              <span>{index + 1}. {entry.displayName}</span>
              <span className="text-[#ffb47c]">{entry.monthlyPoints} pts</span>
            </li>)}
          </ol>)}
        </section>
    </main>
    <BottomNav />
  </>;
}
