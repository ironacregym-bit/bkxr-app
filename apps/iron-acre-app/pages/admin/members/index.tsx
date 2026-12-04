
// /pages/admin/members/index.tsx
import Head from "next/head";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import BottomNav from "../../../components/BottomNav";
import PageIntro, { introActionClass } from "../../../components/iron-acre/PageIntro";

const fetcher = (u: string) => fetch(u).then((r) => {
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
});

function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

type MemberItem = {
  email: string;
  name?: string | null;
  membership_status?: string | null;
  subscription_status?: string | null;
  updated_at?: string | null;
};

type ListResp = {
  items: MemberItem[];
  nextCursor?: string | null;
};

export default function AdminMembersIndex() {
  const mounted = useMounted();
  const { data: session, status } = useSession();
  const role = (session?.user as any)?.role || "user";
  const isAllowed = !!session && (role === "admin" || role === "gym");

  const [cursor, setCursor] = useState<string | null>(null);
  const [previousCursors, setPreviousCursors] = useState<Array<string | null>>([]);
  const [query, setQuery] = useState("");

  const swrKey = mounted && isAllowed ? `/api/admin/members/list?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}` : null;
  const { data, error, isValidating, mutate } = useSWR<ListResp>(swrKey, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
  });

  const items = Array.isArray(data?.items) ? data!.items : [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((m) => {
      const hay = `${m.email || ""} ${m.name || ""} ${m.membership_status || ""} ${m.subscription_status || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, query]);

  return (
    <>
      <Head>
        <title>Members • Admin • BXKR</title>
      </Head>

      <main className="container py-3" style={{ color: "#fff", paddingBottom: 90 }}>
        <PageIntro eyebrow="Gym management" title="Members" description="Find a member and manage their details."
          actions={<Link href="/admin" className={introActionClass}>Admin home</Link>} />

        {!mounted || status === "loading" ? (
          <div className="container py-4">Checking access…</div>
        ) : !isAllowed ? (
          <div className="container py-4">
            <h3>Access Denied</h3>
            <p>You do not have permission to view this page.</p>
          </div>
        ) : (
          <>
            {/* Search */}
            <div className="futuristic-card p-3 mb-3">
              <label htmlFor="member-search" className="form-label">Search this page</label>
              <input
                id="member-search"
                type="text"
                className="form-control"
                placeholder="Search by name, email, or status"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search members"
              />
              <p className="text-dim small mt-2 mb-0">Search filters the members on the current page.</p>
            </div>

            {/* List */}
            <div className="d-grid gap-2">
              {error && <div className="futuristic-card p-3" role="alert">Unable to load members. <button type="button" className="ia-btn ia-btn-muted" onClick={() => void mutate()}>Try again</button></div>}
              {!data && !error && <div className="futuristic-card p-3" role="status">Loading members…</div>}
              {!error && filtered.map((m) => {
                const href = `/admin/members/${encodeURIComponent(m.email)}`;
                return (
                  <Link key={m.email} href={href} className="text-decoration-none">
                    <div className="futuristic-card p-3">
                      <div className="d-flex align-items-center justify-content-between">
                        <div>
                          <div className="fw-semibold" style={{ color: "#fff" }}>
                            {m.name || m.email}
                          </div>
                          <div className="small text-dim">
                            {m.email}
                          </div>
                          <div className="small text-dim mt-1">
                            Membership: <span className="text-white">{m.membership_status || "—"}</span> · Sub:{" "}
                            <span className="text-white">{m.subscription_status || "—"}</span>
                          </div>
                        </div>
                        <div className="text-end small text-muted">
                          <i className="fa fa-chevron-right" aria-hidden="true" />
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}

              {data && !error && filtered.length === 0 && (
                <div className="futuristic-card p-3 text-dim">No members found on this page.</div>
              )}
            </div>

            {/* Pagination */}
            {data && !error && <div className="d-flex flex-wrap gap-2 mt-3">
              {previousCursors.length > 0 && (
                <button type="button" className="ia-btn ia-btn-muted" disabled={isValidating} onClick={() => {
                  setCursor(previousCursors[previousCursors.length - 1]);
                  setPreviousCursors((previous) => previous.slice(0, -1));
                }}>Previous page</button>
              )}
              {data.nextCursor ? (
                <button
                  type="button"
                  className="ia-btn ia-btn-primary"
                  onClick={() => { setPreviousCursors((previous) => [...previous, cursor]); setCursor(data.nextCursor || null); }}
                  disabled={isValidating}
                >
                  {isValidating ? "Loading…" : "Next page"}
                </button>
              ) : (
                <span className="text-dim align-self-center">End of list</span>
              )}
            </div>}
          </>
        )}
      </main>

      <BottomNav />
    </>
  );
}
