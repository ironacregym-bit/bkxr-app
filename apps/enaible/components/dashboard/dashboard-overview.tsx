import DashboardAnalytics from "@/components/dashboard-analytics";

import { AttentionRequired } from "./attention-required";
import { AgentStatus } from "./agent-status";
import { NextSteps } from "./next-steps";

import { canViewAgents } from "@/lib/dashboard/permissions";

import type { WorkspaceState } from "@/lib/dashboard/types";

type Props = {
  workspace: WorkspaceState;
};

export function DashboardOverview({ workspace }: Props) {
  const organization = workspace.activeOrganization;

  if (!organization) {
    return null;
  }

  const firstName = workspace.user?.name?.split(" ")[0];

  return (
    <>
      <div>
        <p className="text-sm font-medium text-primary">
          {organization.name}
        </p>

        <h1 className="mt-2 text-3xl font-semibold">
          Welcome{firstName ? `, ${firstName}` : ""}
        </h1>

        <p className="mt-2 text-sm text-muted-foreground">
          Your agents, activity and tasks in one place.
        </p>
      </div>

      <DashboardAnalytics
        key={organization.tenantId}
        tenantId={organization.tenantId}
        canView={canViewAgents(organization.role)}
      />

      <div className="grid gap-5 md:grid-cols-2">
        <AttentionRequired
          agents={workspace.agents}
          incomplete={workspace.warnings.length > 0}
        />

        <NextSteps />
      </div>

      <AgentStatus
        agents={workspace.agents}
        incomplete={workspace.warnings.length > 0}
      />
    </>
  );
}
