import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

type Props = { loading?: boolean; error?: string; empty?: string; onRetry?: () => void };

/** Shared loading, error and empty states for coach lists. */
export default function DataState({ loading, error, empty, onRetry }: Props) {
  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-destructive/40 p-6 text-center text-sm">
        <p>{error}</p>
        {onRetry && <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Try again</Button>}
      </div>
    );
  }
  if (loading) {
    return (
      <div role="status" className="space-y-2">
        <span className="sr-only">Loading…</span>
        {[0, 1, 2, 3].map((row) => <Skeleton key={row} className="h-12 w-full" />)}
      </div>
    );
  }
  return empty ? <p role="status" className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{empty}</p> : null;
}
