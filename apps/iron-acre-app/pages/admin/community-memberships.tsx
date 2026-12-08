import Head from "next/head";
import { useState } from "react";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import BottomNav from "../../components/BottomNav";
import PageIntro from "../../components/iron-acre/PageIntro";

type Member = { id: string; email: string; status: string; requestedAt?: string };
const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load requests");
  return response.json() as Promise<{ members: Member[] }>;
};

export default function CommunityMembershipsPage() {
  const { data: session, status } = useSession();
  const admin = session?.user?.role === "admin";
  const { data, error, mutate } = useSWR(status === "authenticated" && admin ? "/api/admin/community-memberships" : null, fetcher);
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
  return <>
    <Head><title>Membership requests · Iron Acre Gym</title></Head>
    <main className="container py-3">
      <PageIntro eyebrow="Admin" title="Membership requests" description="Review community membership requests. Chat and rewards do not require approval." />
      {status === "loading" && <p>Checking access…</p>}
      {status !== "loading" && !admin && <p>Administrator access required.</p>}
      {error && <p role="alert">Unable to load requests.</p>}
      {admin && !data && !error && <p>Loading requests…</p>}
      {data && members.length === 0 && <p>No membership requests yet.</p>}
      {message && <p role="alert">{message}</p>}
      <div className="grid gap-3">
        {members.map((member) => <section key={member.id} className="ia-tile ia-tile-pad">
          <p className="font-semibold">{member.email}</p>
          <p className="text-dim">Status: {member.status}</p>
          <div className="flex flex-wrap gap-2">
            {member.status !== "approved" && <button className="ia-btn ia-btn-primary" disabled={!!busy} onClick={() => decide(member.id, "approved")}>Approve</button>}
            {member.status !== "rejected" && <button className="ia-btn" disabled={!!busy} onClick={() => decide(member.id, "rejected")}>{member.status === "approved" ? "Remove access" : "Decline"}</button>}
          </div>
        </section>)}
      </div>
    </main>
    <BottomNav />
  </>;
}
