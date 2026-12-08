import Link from "next/link";
import { ChevronRight, Flame, Trophy } from "lucide-react";
import useSWR from "swr";

type Summary = { score: { streak: number; monthlyPoints: number } };

async function fetchSummary([url]: [string, string]): Promise<Summary> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load rewards");
  return response.json();
}

export default function RewardsStreakCard({ email }: { email: string }) {
  const { data, error, mutate } = useSWR(
    email ? ["/api/community/rewards?view=summary", email] as [string, string] : null,
    fetchSummary,
    { revalidateOnFocus: false, dedupingInterval: 60_000 }
  );

  return <section className="mb-4 rounded-2xl border border-orange-400/30 bg-[#3a2218] p-4 text-white">
    <Link href="/rewards" className="flex items-center gap-3 text-white no-underline">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-orange-500/20 text-orange-400">
        <Flame aria-hidden="true" size={26} fill="currentColor" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold uppercase tracking-wider text-orange-200">Your consistency</span>
        <strong className="block text-xl">{data ? `${data.score.streak} day streak` : "Rewards & streaks"}</strong>
        <span className="flex items-center gap-1 text-sm text-orange-200">
          <Trophy aria-hidden="true" size={14} />
          {data ? `${data.score.monthlyPoints} workout days this month` : error ? "Rewards unavailable" : "Loading your progress…"}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="shrink-0 text-orange-300" />
    </Link>
    {error && <button type="button" className="mt-2 text-sm text-orange-200 underline" onClick={() => void mutate()}>Retry rewards</button>}
  </section>;
}
