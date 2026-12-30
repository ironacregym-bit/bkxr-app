import { useState } from "react";
import useSWRInfinite from "swr/infinite";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import DataState from "@/components/coach/DataState";
import { fetchJson, formatDate, Stat } from "./shared";

export type FeedKind = "checkins" | "habits" | "nutrition" | "workouts";
type Entry = { id: string; data: any };
type Page = { items: Entry[]; nextCursor?: string | null };

const EMPTY: Record<FeedKind, string> = {
  checkins: "No check-ins yet.",
  habits: "No habits logged yet.",
  nutrition: "No food logged yet.",
  workouts: "No completed workouts yet.",
};
const HIDDEN = new Set(["id", "user_email", "tenantId", "date", "created_at", "updated_at", "title", "name", "workout_name"]);

export default function ActivityFeed({ kind, email }: { kind: FeedKind; email: string }) {
  const { data, error, isValidating, size, setSize, mutate } = useSWRInfinite<Page>(
    (index, previous: Page | null) => {
      if (previous && !previous.nextCursor) return null;
      const params = new URLSearchParams({ email });
      if (index && previous?.nextCursor) params.set("cursor", previous.nextCursor);
      return `/api/admin/members/${kind}?${params}`;
    },
    fetchJson,
    { revalidateOnFocus: false }
  );
  const items = data?.flatMap((page) => page.items || []) || [];
  const more = Boolean(data?.[data.length - 1]?.nextCursor);

  if (error || !data || !items.length) {
    return <DataState loading={!data && !error} error={error?.message} empty={EMPTY[kind]} onRetry={() => mutate()} />;
  }

  return (
    <div className="space-y-3">
      {items.map(({ id, data: entry }) => (
        <Card key={id} className="p-4">
          {kind === "checkins" ? <Checkin entry={entry} />
            : kind === "nutrition" ? <Nutrition id={id} entry={entry} />
            : <Generic id={id} entry={entry} />}
        </Card>
      ))}
      {more && (
        <Button variant="outline" className="w-full" disabled={isValidating} onClick={() => setSize(size + 1)}>
          {isValidating ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );
}

function Checkin({ entry }: { entry: any }) {
  const [showPhotos, setShowPhotos] = useState(false);
  const photos = [
    ["Front", entry.progress_photo_front],
    ["Side", entry.progress_photos_side || entry.progress_photo_side],
    ["Back", entry.progress_photos_back || entry.progress_photo_back],
  ].filter(([, src]) => src);
  const goals = entry.weekly_goals_achieved;

  return (
    <div className="space-y-3">
      <h3 className="font-bold">Week ending {formatDate(entry.week_friday_ymd)}</h3>
      <dl className="grid grid-cols-3 gap-3">
        <Stat label="Weight" value={entry.weight ?? "—"} />
        <Stat label="Stress" value={entry.stress_levels ?? "—"} />
        <Stat label="Goals met" value={typeof goals === "boolean" ? (goals ? "Yes" : "No") : "—"} />
      </dl>
      {entry.notes && <p className="whitespace-pre-wrap text-sm">{entry.notes}</p>}
      {entry.next_week_goals && <p className="whitespace-pre-wrap text-sm text-muted-foreground">Next week: {entry.next_week_goals}</p>}
      {photos.length > 0 && (
        <Button variant="outline" size="sm" onClick={() => setShowPhotos((v) => !v)}>
          {showPhotos ? "Hide photos" : "Show progress photos"}
        </Button>
      )}
      {showPhotos && (
        <div className="grid gap-3 sm:grid-cols-3">
          {photos.map(([label, src]) => (
            <img key={label} src={src} alt={`${label} progress`} loading="lazy" className="w-full rounded-lg border border-border" />
          ))}
        </div>
      )}
    </div>
  );
}

function Nutrition({ id, entry }: { id: string; entry: any }) {
  return (
    <div className="space-y-3">
      <h3 className="font-bold">{formatDate(entry.date || id)}</h3>
      <dl className="grid grid-cols-3 gap-3">
        <Stat label="Items" value={entry.items_count ?? 0} />
        <Stat label="Protein (g)" value={entry.total_protein ?? 0} />
        <Stat label="Total grams" value={entry.total_grams ?? 0} />
      </dl>
      {Object.entries<any>(entry.per_meal || {}).map(([meal, m]) => (
        <p key={meal} className="text-sm text-muted-foreground">
          <span className="font-medium capitalize text-foreground">{meal}</span>: {m?.protein ?? 0}g protein · {m?.grams ?? 0}g · {m?.items ?? 0} items
        </p>
      ))}
    </div>
  );
}

function Generic({ id, entry }: { id: string; entry: any }) {
  const date = entry.date || entry.completed_date || entry.performed_at || entry.logged_at;
  const details = Object.entries(entry)
    .filter(([key, value]) => !HIDDEN.has(key) && value !== "" && ["string", "number", "boolean"].includes(typeof value))
    .slice(0, 6);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-bold">{entry.workout_name || entry.title || entry.name || entry.activity_type || (date ? formatDate(date) : id)}</h3>
        {date && <span className="text-sm text-muted-foreground">{formatDate(date)}</span>}
      </div>
      {details.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {details.map(([key, value]) => (
            <Stat key={key} label={key.replace(/_/g, " ")} value={String(value)} />
          ))}
        </dl>
      )}
    </div>
  );
}
