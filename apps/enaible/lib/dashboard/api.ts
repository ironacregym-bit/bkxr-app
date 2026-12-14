import type { OrganizationMembership } from "@/lib/schemas";

import type {
  User,
  AgentSummary,
  AgentSummaries,
  WorkspaceData,
} from "./types";

import {
  canViewAgents,
  canManageOrganisation,
  canCheckPlatformAdmin,
} from "./permissions";

async function request<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    ...options,
  });

  const result: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error =
      result &&
      typeof result === "object" &&
      "error" in result &&
      typeof result.error === "string"
        ? result.error
        : `Request failed (${response.status})`;

    throw new Error(error);
  }

  return result as T;
}

export async function getCurrentUser(): Promise<User> {
  const result = await request<{ user: User }>("/api/auth/me");

  return result.user;
}

export async function getOrganizations(): Promise<
  OrganizationMembership[]
> {
  const result = await request<{
    organizations: OrganizationMembership[];
  }>("/api/organizations");

  return result.organizations;
}

export async function getActiveOrganization(): Promise<
  OrganizationMembership | null
> {
  const response = await fetch("/api/organizations/active", {
    cache: "no-store",
  });

  if (response.status === 403) {
    return null;
  }

  if (response.status === 401) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  if (!response.ok) {
    throw new Error("Could not load your organisation.");
  }

  const result = await response.json();

  return result.organization;
}

export async function selectActiveOrganization(
  tenantId: string
): Promise<void> {
  await request("/api/organizations/select", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tenantId }),
  });
}

export async function createNewOrganization(
  name: string
): Promise<string> {
  const result = await request<{
    organization: { tenantId: string };
  }>("/api/organizations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name }),
  });

  return result.organization.tenantId;
}

async function getWorkoutSummary(): Promise<
  AgentSummary | null
> {
  const access = await request<{ canWrite: boolean }>(
    "/api/agents/subscription?agentId=workout-builder"
  );

  if (!access.canWrite) {
    return null;
  }

  const [drafts, logs] = await Promise.all([
    request<{ drafts: { status: string }[] }>(
      "/api/workout/drafts"
    ),
    request<{ executions: { status: string }[] }>(
      "/api/agents/logs?agentId=workout-builder"
    ),
  ]);

  return {
    drafts: drafts.drafts.filter(
      (draft) => draft.status === "draft"
    ).length,

    running: logs.executions.filter(
      (execution) => execution.status === "running"
    ).length,
  };
}

async function getInvoiceSummary(): Promise<
  AgentSummary | null
> {
  const setup = await request<{ subscribed: boolean }>(
    "/api/invoice-agent/setup"
  );

  if (!setup.subscribed) {
    return null;
  }

  const invoices = await request<{
    canWrite: boolean;
    invoices: { status: string }[];
  }>("/api/invoice-agent/invoices");

  if (!invoices.canWrite) {
    return null;
  }

  const logs = await request<{
    executions: { status: string }[];
  }>("/api/agents/logs?agentId=invoice-processor");

  return {
    drafts: invoices.invoices.filter(
      (invoice) => invoice.status === "draft"
    ).length,

    running: logs.executions.filter(
      (execution) => execution.status === "running"
    ).length,
  };
}

async function checkPlatformAdmin(): Promise<boolean> {
  const response = await fetch(
    "/api/agents/grant?agentId=workout-builder",
    { cache: "no-store" }
  );

  if (response.status === 403) {
    return false;
  }

  if (!response.ok) {
    throw new Error("Could not check platform administrator access.");
  }

  return true;
}

export async function getWorkspaceData(): Promise<WorkspaceData> {
  const [user, organizations, activeOrganization] =
    await Promise.all([
      getCurrentUser(),
      getOrganizations(),
      getActiveOrganization(),
    ]);

  const agents: AgentSummaries = {
    workout: null,
    invoice: null,
  };

  const warnings: string[] = [];
  let platformAdmin = false;

  if (!activeOrganization) {
    return {
      user,
      organizations,
      activeOrganization,
      agents,
      platformAdmin,
      warnings,
    };
  }

  const tasks: Promise<void>[] = [];

  if (canViewAgents(activeOrganization.role)) {
    tasks.push(
      getWorkoutSummary()
        .then((summary) => {
          agents.workout = summary;
        })
        .catch(() => {
          warnings.push("Could not load workout agent activity.");
        })
    );
  }

  if (canManageOrganisation(activeOrganization.role)) {
    tasks.push(
      getInvoiceSummary()
        .then((summary) => {
          agents.invoice = summary;
        })
        .catch(() => {
          warnings.push("Could not load invoice agent activity.");
        })
    );
  }

  if (canCheckPlatformAdmin(activeOrganization.role)) {
    tasks.push(
      checkPlatformAdmin()
        .then((allowed) => {
          platformAdmin = allowed;
        })
        .catch(() => {
          warnings.push("Could not check administrator access.");
        })
    );
  }

  await Promise.all(tasks);

  return {
    user,
    organizations,
    activeOrganization,
    agents,
    platformAdmin,
    warnings,
  };
}
