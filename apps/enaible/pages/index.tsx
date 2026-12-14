import { DashboardLayout } from "@/components/dashboard/dashboard-layout";
import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { OrganisationOnboarding } from "@/components/dashboard/organisation-onboarding";
import { useWorkspace } from "@/hooks/use-workspace";

export default function DashboardPage() {
  const workspace = useWorkspace();

  if (workspace.loading) {
    return (
      <main
        role="status"
        className="flex min-h-screen items-center justify-center text-muted-foreground"
      >
        Loading your workspace...
      </main>
    );
  }

  if (!workspace.user) {
    return (
      <main className="p-8" role="alert">
        <p>{workspace.error || "Could not load your account."}</p>

        <button
          type="button"
          onClick={() => void workspace.reload()}
          className="mt-4 text-primary"
        >
          Try again
        </button>
      </main>
    );
  }

  return (
    <DashboardLayout workspace={workspace}>
      {workspace.activeOrganization ? (
        <DashboardOverview workspace={workspace} />
      ) : (
        <OrganisationOnboarding workspace={workspace} />
      )}
    </DashboardLayout>
  );
}
