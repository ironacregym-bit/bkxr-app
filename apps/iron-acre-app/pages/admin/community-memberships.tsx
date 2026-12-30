import { useState } from "react";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DataState from "../../components/coach/DataState";
import MemberAvatar from "../../components/coach/MemberAvatar";
import PageHeader from "../../components/coach/PageHeader";

type Member = { id: string; email: string; status: string; requestedAt?: string };
const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load requests");
  return response.json() as Promise<{ members: Member[] }>;
};

export default function CommunityMembershipsPage() {
  const { data: session } = useSession();
  const admin = session?.user?.role === "admin";
  const { data, error, mutate } = useSWR(admin ? "/api/admin/community-memberships" : null, fetcher);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  async function decide(id: string, decision: "approved" | "rejected") {
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch("/api/admin/community-memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: id, status: decision }),
      });
      if (!response.ok) throw new Error("Unable to update membership");
      await mutate();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to update membership");
    } finally {
      setBusy("");
    }
  }

  const members = [...(data?.members ?? [])].sort((a, b) =>
    (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || a.email.localeCompare(b.email));

  return (
    <main className="max-w-4xl p-4 sm:p-6">
      <PageHeader title="Community" description="Review membership requests. Chat and rewards do not need approval." />
      {error && <DataState error={error.message} onRetry={() => void mutate()} />}
      {!data && !error && <DataState loading />}
      {data && !members.length && <DataState empty="No membership requests yet." />}
      {message && <p role="alert" className="mb-3 text-sm text-destructive">{message}</p>}
      {!!members.length && (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center gap-3 p-3">
              <MemberAvatar name={member.email} />
              <span className="min-w-0 flex-1 truncate font-semibold">{member.email}</span>
              <Badge variant="outline" className="capitalize">{member.status}</Badge>
              {member.status !== "approved" && <Button size="sm" disabled={!!busy} onClick={() => decide(member.id, "approved")}>Approve</Button>}
              {member.status !== "rejected" && (
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decide(member.id, "rejected")}>
                  {member.status === "approved" ? "Remove access" : "Decline"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
