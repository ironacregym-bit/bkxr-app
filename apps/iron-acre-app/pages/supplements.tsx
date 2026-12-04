
"use client";

import useSWR from "swr";
import BottomNav from "../components/BottomNav";
import Link from "next/link";
import PageIntro, { introActionClass } from "../components/iron-acre/PageIntro";

const fetcher = (u: string) => fetch(u).then((r) => {
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
});

type Supplement = {
  id: string;
  name: string;
  quantity?: string | number | null; // e.g., "90 capsules" or 90
  link?: string | null;              // product URL
  brand?: string | null;
  notes?: string | null;
  image_url?: string | null;
  // Any extra fields in your collection will be ignored by this UI
};

export default function SupplementsPage() {
  const { data, error, isLoading, mutate } = useSWR("/api/supplements/list", fetcher);
  const items: Supplement[] = data?.supplements ?? [];

  return (
    <>
      <main className="container py-3" style={{ paddingBottom: "90px", color: "#fff" }}>
        <PageIntro eyebrow="Your tools" title="Supplements" description="Explore recommended supplements and their product pages."
          actions={<Link href="/more" className={introActionClass}>More</Link>} />

        {isLoading && <div className="futuristic-card p-3 mb-3">Loading supplements…</div>}
        {error && <div className="futuristic-card p-3 mb-3" role="alert">Failed to load supplements. <button type="button" className="ia-btn ia-btn-muted" onClick={() => void mutate()}>Try again</button></div>}

        {items.length === 0 && !isLoading && !error && (
          <div className="futuristic-card p-3 mb-3 text-dim">No supplements found.</div>
        )}

        {/* List */}
        <div className="row g-3">
          {!error && items.map((s) => (
            <div className="col-12" key={s.id}>
                <div className="futuristic-card p-3 d-flex align-items-center justify-content-between">
                  <div className="d-flex align-items-center gap-3">
                    {/* Image (optional) */}
                    {s.image_url ? (
                      <img
                        src={s.image_url}
                        alt={s.name}
                        style={{ width: 56, height: 56, borderRadius: 12, objectFit: "cover", border: "1px solid rgba(255,255,255,0.12)" }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 12,
                          background: "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.12)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#fff",
                        }}
                      >
                        <i className="fas fa-pills" aria-hidden="true" />
                      </div>
                    )}

                    <div>
                      <div className="fw-bold">{s.name}{s.brand ? ` — ${s.brand}` : ""}</div>
                      <div className="small text-dim">
                        {s.quantity != null ? `Qty: ${String(s.quantity)}` : "Qty: —"}
                        {s.notes ? ` • ${s.notes}` : ""}
                      </div>
                    </div>
                  </div>

                  <div className="d-flex align-items-center gap-2">
                    {s.link ? (
                      <a href={s.link} target="_blank" rel="noopener noreferrer" className="ia-btn ia-btn-muted" aria-label={`Open ${s.name} product page`}>
                        View <i className="fas fa-external-link-alt" aria-hidden="true" />
                      </a>
                    ) : <span className="text-dim small">No link</span>}
                  </div>
                </div>
            </div>
          ))}
        </div>
      </main>

      <BottomNav />
    </>
  );
}
