import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import ConversationList, { type Conversation } from "../../components/coach/ConversationList";
import DataState from "../../components/coach/DataState";
import PageHeader from "../../components/coach/PageHeader";
import CoachConversation from "../../components/iron-acre/CoachConversation";

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load the inbox");
  return response.json() as Promise<{ members: Conversation[] }>;
};

export default function CoachInbox() {
  const router = useRouter();
  const { data: session } = useSession();
  const admin = session?.user?.role === "admin";
  const { data, error, mutate } = useSWR(admin ? "/api/admin/community-chat" : null, fetcher, { refreshInterval: 15000 });
  const selected = typeof router.query.memberId === "string" ? router.query.memberId : "";
  const member = data?.members.find((item) => item.id === selected);

  return (
    <main className="p-4 sm:p-6">
      <PageHeader title="Inbox" description="Conversations are shared with the coaching team." />
      {error && <DataState error={error.message} onRetry={() => void mutate()} />}
      {!data && !error && <DataState loading />}
      {data && !data.members.length && <DataState empty="No conversations yet." />}
      {!!data?.members.length && (
        <div className="grid items-start gap-4 md:grid-cols-[18rem_minmax(0,1fr)]">
          <ConversationList conversations={data.members} selected={selected}
            onSelect={(memberId) => void router.replace({ query: { memberId } }, undefined, { shallow: true })} />
          {member ? (
            <div className="min-w-0">
              <h2 className="mb-3 truncate text-xl font-bold">{member.email}</h2>
              <CoachConversation key={member.id} memberId={member.id} staff />
            </div>
          ) : <DataState empty="Choose a conversation." />}
        </div>
      )}
    </main>
  );
}
