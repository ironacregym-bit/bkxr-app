import useSWR from "swr";
import { useTheme } from "next-themes";
import { CategoryScale, Chart as ChartJS, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { Line } from "react-chartjs-2";
import { Card } from "@/components/ui/card";
import DataState from "@/components/coach/DataState";
import { fetchJson } from "./shared";

ChartJS.register(LineElement, PointElement, CategoryScale, LinearScale, Tooltip);

type Row = { date: string; weight_kg: number | null; body_fat_pct: number | null };

export const seriesKey = (email: string) => `/api/checkins/series?email=${encodeURIComponent(email)}&limit=1000`;

const CHARTS = [
  ["weight_kg", "Weight (kg)", "#f97316"],
  ["body_fat_pct", "Body fat (%)", "#0ea5e9"],
] as const;

export default function ProgressCharts({ email }: { email: string }) {
  const { data, error } = useSWR<{ results: Row[] }>(seriesKey(email), fetchJson, {
    revalidateOnFocus: false, shouldRetryOnError: false,
  });
  const dark = useTheme().resolvedTheme === "dark";
  const axis = dark ? "#a1a1aa" : "#52525b";
  const grid = dark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)";
  // The API returns newest first.
  const rows = [...(data?.results || [])].reverse();

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {CHARTS.map(([key, label, color]) => (
        <Card key={key} className="p-4">
          <h3 className="mb-2 font-bold">{label}</h3>
          {error || !data || !rows.length ? (
            <DataState loading={!data && !error} error={error ? "Unable to load the chart." : undefined} empty="No check-ins yet." />
          ) : (
            <Line
              data={{
                labels: rows.map((r) => new Date(r.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })),
                datasets: [{ label, data: rows.map((r) => r[key]), borderColor: color, backgroundColor: color, tension: 0.3, pointRadius: 2 }],
              }}
              options={{
                responsive: true,
                scales: {
                  x: { ticks: { color: axis }, grid: { color: grid } },
                  y: { ticks: { color: axis }, grid: { color: grid } },
                },
              }}
            />
          )}
        </Card>
      ))}
    </div>
  );
}
