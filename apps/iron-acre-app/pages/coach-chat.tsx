import Head from "next/head";
import { useSession } from "next-auth/react";
import BottomNav from "../components/BottomNav";
import PageIntro from "../components/iron-acre/PageIntro";
import CoachConversation from "../components/iron-acre/CoachConversation";

export default function CoachChat() {
  const { status } = useSession();
  return <>
    <Head><title>Coach chat · Iron Acre Gym</title></Head>
    <main className="container py-3">
      <PageIntro eyebrow="Your coaching team" title="Coach chat" description="A private conversation with the Iron Acre coaching team." />
      {status === "loading" && <p>Checking sign-in…</p>}
      {status === "unauthenticated" && <p>Please sign in to message your coach.</p>}
      {status === "authenticated" && <CoachConversation />}
    </main>
    <BottomNav />
  </>;
}
