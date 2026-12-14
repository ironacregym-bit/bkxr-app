import type { OrganizationMembership } from "@/lib/schemas";

export type User = {
  uid: string;
  email: string | null;
  name: string | null;
};

export type AgentSummary = {
  drafts: number;
  running: number;
};

export type AgentSummaries = {
  workout: AgentSummary | null;
  invoice: AgentSummary | null;
};

export type WorkspaceData = {
  user: User;
  organizations: OrganizationMembership[];
  activeOrganization: OrganizationMembership | null;
  agents: AgentSummaries;
  platformAdmin: boolean;
  warnings: string[];
};

export type WorkspaceState = {
  user: User | null;
  organizations: OrganizationMembership[];
  activeOrganization: OrganizationMembership | null;
  agents: AgentSummaries;
  platformAdmin: boolean;
  warnings: string[];
  loading: boolean;
  saving: boolean;
  error: string;

  reload: () => Promise<void>;
  selectOrganization: (tenantId: string) => Promise<boolean>;
  createOrganization: (name: string) => Promise<boolean>;
  signOut: () => Promise<void>;
};
