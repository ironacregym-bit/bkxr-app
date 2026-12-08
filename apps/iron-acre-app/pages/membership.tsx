import Head from "next/head";
import { useState } from "react";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import BottomNav from "../components/BottomNav";
import PageIntro from "../components/iron-acre/PageIntro";

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load membership");
  return response.json() as Promise<{ status: string }>;
};

export default function MembershipPage() {
  const { status } = useSession();
  const { data, error, mutate } = useSWR(status === "authenticated" ? "/api/community/membership" : null, fetcher);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function requestMembership() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/community/membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!response.ok) throw new Error("Unable to request membership");
      await mutate();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to request membership");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Head><title>Membership · Iron Acre Gym</title></Head>
    <main className="container py-3">
      <PageIntro eyebrow="Your community" title="Membership" description="Check the status of your community membership request. Coach chat and rewards are available to signed-in users." />
      <p className="text-dim text-sm">This request does not change gym billing, class access or programme assignments.</p>
      <section className="ia-tile ia-tile-pad">
        {status === "unauthenticated" && <p>Please sign in to request access.</p>}
        {status === "loading" && <p>Checking sign-in…</p>}
        {error && <p role="alert">Unable to load your membership. Please try again.</p>}
        {status === "authenticated" && !data && !error && <p>Loading membership…</p>}
        {data?.status === "approved" && <p>Your membership is approved.</p>}
        {data?.status === "pending" && <p>Your request is waiting for staff approval.</p>}
        {(data?.status === "none" || data?.status === "rejected") && <>
          <p>{data.status === "rejected" ? "Your request was not approved. You can request a review." : "Request access to the Iron Acre community."}</p>
          <button type="button" className="ia-btn ia-btn-primary" disabled={busy} onClick={requestMembership}>
            {busy ? "Sending…" : "Request membership"}
          </button>
        </>}
        {message && <p role="alert">{message}</p>}
      </section>
    </main>
    <BottomNav />
  </>;
}
