import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import type { AgentSummaries } from "@/lib/dashboard/types";

type Props = {
  agents: AgentSummaries;
  incomplete: boolean;
};

export function AttentionRequired({ agents, incomplete }: Props) {
  const tasks = [
    agents.workout && {
      name: "Workout drafts",
      count: agents.workout.drafts,
      href: "/workout-agent",
    },
    agents.invoice && {
      name: "Invoice drafts",
      count: agents.invoice.drafts,
      href: "/invoice-agent",
    },
  ].filter(
    (task): task is {
      name: string;
      count: number;
      href: string;
    } => Boolean(task)
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>

        <CardDescription>
          Drafts waiting for review.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {tasks.map((task) => (
          <Link
            key={task.href}
            href={task.href}
            className="flex justify-between rounded-md border border-border p-3 text-sm hover:bg-muted"
          >
            <span>{task.name}</span>
            <strong>{task.count}</strong>
          </Link>
        ))}

        {tasks.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {incomplete
              ? "Some task information is unavailable."
              : "No available agent tasks to show."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
