import type { TenantRole } from "@/lib/schemas";

const AGENT_VIEW_ROLES: TenantRole[] = [
  "platform_admin",
  "owner",
  "administrator",
  "operator",
  "approver",
];

const MANAGER_ROLES: TenantRole[] = [
  "owner",
  "administrator",
];

export function canViewAgents(role: TenantRole): boolean {
  return AGENT_VIEW_ROLES.includes(role);
}

export function canManageOrganisation(
  role: TenantRole
): boolean {
  return MANAGER_ROLES.includes(role);
}

export function canCheckPlatformAdmin(
  role: TenantRole
): boolean {
  return role === "platform_admin" ||
    canManageOrganisation(role);
}
