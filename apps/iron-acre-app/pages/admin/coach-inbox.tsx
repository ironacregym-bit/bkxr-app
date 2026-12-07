import Head from "next/head";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import BottomNav from "../../components/BottomNav";
import PageIntro from "../../components/iron-acre/PageIntro";
import CoachConversation from "../../components/iron-acre/CoachConversation";

type Member = { id: string; email: string; lastMessageAt: string };
const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load inbox");
  return response.json() as Promise<{ members: Member[] }>;
};

export default function CoachInbox() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const admin = session?.user?.role === "admin";
  const { data, error } = useSWR(admin ? "/api/admin/community-chat" : null, fetcher, { refreshInterval: 15000 });
  const selected = typeof router.query.memberId === "string" ? router.query.memberId : "";
  const member = data?.members.find((item) => item.id === selected);
  return <>
    <Head><title>Coach inbox · Iron Acre Gym</title></Head>
    <main className="container py-3">
      <PageIntro eyebrow="Admin" title="Coach inbox" description="Conversations are shared with the coaching team." />
      {status === "loading" && <p>Checking access…</p>}
      {status !== "loading" && !admin && <p>Administrator access required.</p>}
      {error && <p role="alert">Unable to load the inbox.</p>}
      {admin && !data && !error && <p>Loading inbox…</p>}
      {data && !data.members.length && <p>No conversations yet.</p>}
      {data && <div className="grid gap-2 mb-4">{data.members.map((item) =>
        <button key={item.id} className="ia-tile ia-tile-pad text-left" onClick={() => void router.replace({ query: { memberId: item.id } }, undefined, { shallow: true })}>
          <strong>{item.email}</strong><span className="text-dim block">{item.lastMessageAt ? `Last message ${new Date(item.lastMessageAt).toLocaleString("en-GB")}` : "Start a conversation"}</span>
        </button>
      )}</div>}
      {member && <><h2 className="text-lg font-bold mb-3">{member.email}</h2><CoachConversation key={member.id} memberId={member.id} staff /></>}
    </main>
    <BottomNav />
  </>;
}
