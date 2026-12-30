import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import type { GetServerSideProps } from "next";
import { ArrowLeft, ClipboardCheck, Dumbbell } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import DataState from "@/components/coach/DataState";
import MemberAvatar from "@/components/coach/MemberAvatar";
import PageHeader from "@/components/coach/PageHeader";
import ActivityFeed, { type FeedKind } from "@/components/coach/client/ActivityFeed";
import AssignWorkoutPanel from "@/components/coach/client/AssignWorkoutPanel";
import CheckinPanel from "@/components/coach/client/CheckinPanel";
import ProgramCard from "@/components/coach/client/ProgramCard";
import ProgressCharts, { seriesKey } from "@/components/coach/client/ProgressCharts";
import { fetchJson } from "@/components/coach/client/shared";

const TABS: [FeedKind, string][] = [
  ["checkins", "Check-ins"],
  ["habits", "Habits"],
  ["nutrition", "Nutrition"],
  ["workouts", "Workouts"],
];

export default function ClientDetail() {
  const { query } = useRouter();
  const email = typeof query.email === "string" ? query.email : "";
  const { mutate: mutateGlobal } = useSWRConfig();
  const [panel, setPanel] = useState<"workout" | "checkin" | null>(null);
  const { data, error, mutate } = useSWR<{ user: any }>(
    email ? `/api/admin/members/get?email=${encodeURIComponent(email)}` : null,
    fetchJson,
    { revalidateOnFocus: false }
  );

  const profile = data?.user;
  const name = profile?.display_name || profile?.name || profile?.profile?.name || email;
  const refreshFeed = (kind: FeedKind) =>
    mutateGlobal(unstable_serialize(() => `/api/admin/members/${kind}?${new URLSearchParams({ email })}`));

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <Link href="/admin/members" className={buttonVariants({ variant: "ghost", size: "sm" })}>
        <ArrowLeft className="h-4 w-4" /> Clients
      </Link>

      {!profile ? (
        <DataState loading={!error} error={error?.message} onRetry={() => mutate()} />
      ) : (
        <>
          <PageHeader
            title={name}
            description={email}
            actions={
              <>
                <Button onClick={() => setPanel("workout")}><Dumbbell className="h-4 w-4" /> Assign workout</Button>
                <Button variant="outline" onClick={() => setPanel("checkin")}><ClipboardCheck className="h-4 w-4" /> Create check-in</Button>
              </>
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <MemberAvatar name={name} image={profile.image} />
            <Badge variant="secondary">Membership: {profile.membership_status || "—"}</Badge>
            <Badge variant="secondary">Subscription: {profile.subscription_status || "—"}</Badge>
            <Badge variant="outline">Gym: {profile.gym_id || "—"}</Badge>
          </div>

          <ProgramCard profile={profile} userEmail={email} onAssigned={() => mutate()} />
          <ProgressCharts email={email} />

          <Tabs key={email} defaultValue="checkins">
            <TabsList className="flex w-full justify-start overflow-x-auto sm:w-auto sm:inline-flex">
              {TABS.map(([kind, label]) => <TabsTrigger key={kind} value={kind}>{label}</TabsTrigger>)}
            </TabsList>
            {TABS.map(([kind]) => (
              <TabsContent key={kind} value={kind}><ActivityFeed kind={kind} email={email} /></TabsContent>
            ))}
          </Tabs>

          <AssignWorkoutPanel
            open={panel === "workout"}
            onClose={() => setPanel(null)}
            userEmail={email}
            onAssigned={() => refreshFeed("workouts")}
          />
          <CheckinPanel
            open={panel === "checkin"}
            onClose={() => setPanel(null)}
            userEmail={email}
            onSaved={() => {
              refreshFeed("checkins");
              mutateGlobal(seriesKey(email));
            }}
          />
        </>
      )}
    </main>
  );
}

export const getServerSideProps: GetServerSideProps = async () => ({ props: {} });
