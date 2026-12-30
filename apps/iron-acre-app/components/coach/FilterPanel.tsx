import { cn } from "@/lib/utils";

export type FilterOption = { value: string; label: string; count?: number };

/** Secondary filter list: a side column on wide screens, a scrolling row on narrow ones. */
export default function FilterPanel({ title, options, value, onChange }: {
  title: string; options: FilterOption[]; value: string; onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 shrink-0 xl:w-48">
      <p className="mb-2 hidden text-xs font-bold uppercase tracking-wider text-muted-foreground xl:block">{title}</p>
      <ul className="flex gap-1 overflow-x-auto p-1 xl:flex-col" aria-label={title}>
        {options.map((option) => (
          <li key={option.value}>
            <button type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
              className={cn("flex w-full items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                value === option.value ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>
              <span>{option.label}</span>
              {option.count !== undefined && <span className="tabular-nums">{option.count}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
