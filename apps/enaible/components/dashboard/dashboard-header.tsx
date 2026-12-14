import { LogOut } from "lucide-react";

import type { OrganizationMembership } from "@/lib/schemas";

type Props = {
  organizations: OrganizationMembership[];
  activeOrganization: OrganizationMembership | null;
  saving: boolean;
  onSelectOrganization: (tenantId: string) => Promise<boolean>;
  onSignOut: () => Promise<void>;
};

export function DashboardHeader({
  organizations,
  activeOrganization,
  saving,
  onSelectOrganization,
  onSignOut,
}: Props) {
  return (
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-3 md:px-8">
      <label className="text-xs text-muted-foreground">
        Organisation

        <select
          aria-label="Select organisation"
          className="ml-3 max-w-48 bg-transparent text-sm font-medium text-foreground"
          disabled={saving || organizations.length === 0}
          value={activeOrganization?.tenantId || ""}
          onChange={(event) =>
            void onSelectOrganization(event.target.value)
          }
        >
          {!activeOrganization && (
            <option value="">Select organisation</option>
          )}

          {organizations.map((organization) => (
            <option
              key={organization.tenantId}
              value={organization.tenantId}
              className="bg-card"
            >
              {organization.name}
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        disabled={saving}
        onClick={() => void onSignOut()}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
    </header>
  );
}
