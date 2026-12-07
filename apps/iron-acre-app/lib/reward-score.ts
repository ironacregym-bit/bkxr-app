export function londonDay(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function calculateRewards(dates: Date[], now = new Date()) {
  const today = londonDay(now);
  const days = [...new Set(dates.filter((date) => Number.isFinite(date.getTime()))
    .map(londonDay).filter((day) => day <= today))].sort();
  const daySet = new Set(days);
  let cursor = daySet.has(today) ? today : previousDay(today);
  let streak = 0;
  while (daySet.has(cursor)) {
    streak++;
    cursor = previousDay(cursor);
  }
  let bestStreak = 0;
  let running = 0;
  let previous = "";
  for (const day of days) {
    running = previous && previousDay(day) === previous ? running + 1 : 1;
    bestStreak = Math.max(bestStreak, running);
    previous = day;
  }
  const [year, month] = today.split("-").map(Number);
  const monthlyHistory = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (5 - index), 1));
    const key = date.toISOString().slice(0, 7);
    return { month: key, points: days.filter((day) => day.startsWith(key)).length };
  });
  return {
    today,
    month: today.slice(0, 7),
    points: days.length,
    monthlyPoints: days.filter((day) => day.startsWith(today.slice(0, 7))).length,
    streak,
    bestStreak,
    monthlyHistory,
  };
}
