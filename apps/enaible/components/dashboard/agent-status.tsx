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

export function AgentStatus({ agents, incomplete }: Props) {
  const availableAgents = [
    agents.workout && {
      name: "Workout builder",
      href: "/workout-agent",
      running: agents.workout.running,
    },
    agents.invoice && {
      name: "Invoice processing",
      href: "/invoice-agent",
      running: agents.invoice.running,
    },
  ].filter(
    (agent): agent is {
      name: string;
      href: string;
      running: number;
    } => Boolean(agent)
  );

  return (
    <Card id="activity">
      <CardHeader>
        <CardTitle>My agents</CardTitle>

        <CardDescription>
          Your available agents and their recorded activity.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {availableAgents.map((agent) => (
          <Link
            key={agent.href}
            href={agent.href}
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-4 hover:bg-muted"
          >
            <span className="text-sm font-medium">
              {agent.name}
            </span>

            <span className="text-xs text-muted-foreground">
              {agent.running > 0
                ? `${agent.running} reported running`
                : "No running executions in loaded records"}
            </span>
          </Link>
        ))}

        {availableAgents.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {incomplete
              ? "Some agent information is unavailable."
              : "No available agents to show."}
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          Based on up to 100 recorded runs per agent.
          Interrupted runs may remain marked running.
        </p>
      </CardContent>
    </Card>
  );
}
