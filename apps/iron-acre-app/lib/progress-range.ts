export function selectStrengthPoints(
  points: { date: string; value: number }[],
  from: string,
  to: string
) {
  return points.filter((point) => point.date >= from && point.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
}
