import type { ReactNode } from "react";

import { DashboardNavigation } from "./dashboard-navigation";
import { DashboardHeader } from "./dashboard-header";

import type { WorkspaceState } from "@/lib/dashboard/types";

type Props = {
  workspace: WorkspaceState;
  children: ReactNode;
};

export function DashboardLayout({
  workspace,
  children,
}: Props) {
  return (
    <div className="min-h-screen md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <DashboardNavigation
        platformAdmin={workspace.platformAdmin}
      />

      <div className="min-w-0">
        <DashboardHeader
          organizations={workspace.organizations}
          activeOrganization={workspace.activeOrganization}
          saving={workspace.saving}
          onSelectOrganization={workspace.selectOrganization}
          onSignOut={workspace.signOut}
        />

        <main className="mx-auto max-w-6xl space-y-6 px-5 py-9 md:px-8">
          {workspace.error && (
            <p
              role="alert"
              className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400"
            >
              {workspace.error}
            </p>
          )}

          {workspace.warnings.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200"
            >
              <p>Some information could not be loaded:</p>

              <ul className="mt-2 list-inside list-disc">
                {workspace.warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
}
