
// pages/shopping/index.tsx
"use client";

import Head from "next/head";
import Link from "next/link";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { useMemo, useState } from "react";
import BottomNav from "../../components/BottomNav";
import PageIntro, { introActionClass } from "../../components/iron-acre/PageIntro";

type ShoppingListMeta = { id: string; name: string; people: number; created_at: string; updated_at: string };
const fetcher = (u: string) => fetch(u).then((r) => {
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
});

export default function ShoppingListsPage() {
  const { status } = useSession();
  const authed = status === "authenticated";

  const { data, error, mutate } = useSWR<{ lists: ShoppingListMeta[] }>(authed ? "/api/shopping/lists" : null, fetcher, {
    revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 30_000,
  });
  const lists = useMemo(() => data?.lists || [], [data]);

  const [name, setName] = useState("");
  const [people, setPeople] = useState("1");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function createList() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/shopping/lists", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim() || "My List", people: Math.max(1, Number(people) || 1) })
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Failed to create");
      setName(""); setPeople("1"); await mutate(); setMsg("List created");
    } catch (e: any) { setMsg(e?.message || "Failed"); } finally { setBusy(false); }
  }
  async function deleteList(id: string) {
    if (!confirm("Delete this list and its items/meals?")) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/shopping/lists", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Failed to delete");
      await mutate(); setMsg("List deleted");
    } catch (e: any) { setMsg(e?.message || "Failed"); } finally { setBusy(false); }
  }

  return (
    <>
      <Head><title>Shopping Lists • Iron Acre Gym</title></Head>
      <main className="container py-3" style={{ paddingBottom: 80, minHeight: "100vh" }}>
        <PageIntro eyebrow="Your fuel" title="Shopping lists" description="Keep the ingredients you need together."
          actions={<Link href="/nutrition-home" className={introActionClass}>Nutrition</Link>} />

        <div className="futuristic-card p-3 mb-3">
          <div className="d-flex flex-wrap align-items-end" style={{ gap: 8 }}>
            <label className="flex-1" style={{ minWidth: 180 }}><span className="form-label">List name</span><input className="form-control" placeholder="My list" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label style={{ width: 120 }}><span className="form-label">People</span><input className="form-control" type="number" min={1} value={people} onChange={(e) => setPeople(e.target.value)} /></label>
            <button type="button" className="ia-btn ia-btn-primary" onClick={createList} disabled={busy || !authed}>
              Create
            </button>
          </div>
          {msg && <div className="alert alert-info mt-2 mb-0">{msg}</div>}
        </div>

        <div className="futuristic-card p-3">
          {status === "unauthenticated" ? (
            <div className="text-dim">Sign in to view your shopping lists.</div>
          ) : status === "loading" || (authed && !data && !error) ? (
            <div className="text-dim" role="status">Loading shopping lists…</div>
          ) : error ? (
            <div role="alert">Unable to load shopping lists. <button type="button" className="ia-btn ia-btn-muted" onClick={() => void mutate()}>Try again</button></div>
          ) : !lists.length ? (
            <div className="text-dim">No lists yet.</div>
          ) : (
            <ul className="list-unstyled m-0">
              {lists.map((L) => (
                <li key={L.id} className="d-flex flex-wrap gap-2 align-items-center justify-content-between" style={{ padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                  <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    <div className="fw-semibold">{L.name}</div>
                    <div className="text-dim" style={{ fontSize: 12 }}>{L.people} people</div>
                  </div>
                  <div className="d-flex" style={{ gap: 8 }}>
                    <Link href={`/shopping/${L.id}`} className="ia-btn ia-btn-muted">Open</Link>
                    <button type="button" className="ia-btn ia-btn-danger" disabled={busy} onClick={() => deleteList(L.id)}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <BottomNav />
    </>
  );
}
