import Link from "next/link";
import { ArrowRight } from "lucide-react";

export type Tool = { title: string; subtitle: string; icon: string; link: string };

export default function ToolGrid({ tools }: { tools: Tool[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {tools.map((tool) => (
        <Link key={tool.link} href={tool.link} className="group flex min-h-20 items-center gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground" aria-hidden="true"><i className={tool.icon} /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-foreground">{tool.title}</span>
            <span className="block text-sm text-muted-foreground">{tool.subtitle}</span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}
