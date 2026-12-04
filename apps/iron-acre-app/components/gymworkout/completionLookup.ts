function dateKey(value: unknown): string | null {
  if (typeof value === "string") {
    if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) || isNaN(new Date(value).getTime())) return null;
    return value.slice(0, 10);
  }
  if (!value || typeof value !== "object") return null;
  const timestamp = value as { _seconds?: unknown; seconds?: unknown; _nanoseconds?: unknown };
  const seconds = timestamp._seconds ?? timestamp.seconds;
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  const nanos = typeof timestamp._nanoseconds === "number" ? timestamp._nanoseconds : 0;
  const date = new Date(seconds * 1000 + nanos / 1e6);
  return isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export function selectedCompletion(response: unknown, selectedDate: string): (Record<string, unknown> & { id: string; sets: unknown[] }) | null {
  if (!response || typeof response !== "object" || !("ok" in response) || response.ok !== true || !("last" in response)) {
    throw new Error("Invalid completion response");
  }
  const last = response.last;
  if (last === null) return null;
  if (!last || typeof last !== "object" || !("id" in last) || typeof last.id !== "string" || !last.id.trim() || !("sets" in last) || !Array.isArray(last.sets)) {
    throw new Error("Invalid completion response");
  }
  const completion = last as Record<string, unknown> & { id: string; sets: unknown[] };
  const date = dateKey(completion.completed_date) || dateKey(completion.date_completed) || dateKey(completion.completed_at);
  if (!date) throw new Error("Completion date is unavailable");
  return date === selectedDate ? completion : null;
}
