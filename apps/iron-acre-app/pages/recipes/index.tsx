
// pages/recipes/index.tsx
"use client";

import Head from "next/head";
import Link from "next/link";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { useMemo, useState } from "react";
import BottomNav from "../../components/BottomNav";
import PageIntro, { introActionClass } from "../../components/iron-acre/PageIntro";

type Recipe = {
  id: string;
  title: string;
  meal_type: "breakfast"|"lunch"|"dinner"|"snack";
  image?: string|null;
  per_serving?: { calories?: number; protein_g?: number; carbs_g?: number; fat_g?: number };
};
const fetcher = (u: string) => fetch(u).then((r) => {
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
});

export default function RecipesPage() {
  const { status } = useSession();
  const authed = status === "authenticated";

  const [mealType, setMealType] = useState<Recipe["meal_type"]>("breakfast");
  const [q, setQ] = useState("");
  const [favouriteError, setFavouriteError] = useState<string | null>(null);
  const [updatingFavourite, setUpdatingFavourite] = useState(false);

  const { data: listResp, error: listError, mutate: retryList } = useSWR<{ recipes: Recipe[] }>(
    authed ? `/api/recipes/list?meal_type=${mealType}&q=${encodeURIComponent(q)}` : null, fetcher
  );
  const recipes = useMemo(() => listResp?.recipes || [], [listResp]);

  const { data: favResp, error: favLoadError, mutate: mutateFavs } = useSWR<{ favourites: string[] }>(
    authed ? `/api/recipes/favourites?limit=100` : null, fetcher
  );
  const favIds = useMemo(() => new Set(favResp?.favourites || []), [favResp]);

  async function toggleFav(id: string, makeFav: boolean) {
    setUpdatingFavourite(true);
    setFavouriteError(null);
    try {
      const response = makeFav
        ? await fetch("/api/recipes/favourites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipe_id: id }),
        })
        : await fetch(`/api/recipes/favourites?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Could not update favourite. Please try again.");
      await mutateFavs();
    } catch (error) {
      setFavouriteError(error instanceof Error ? error.message : "Could not update favourite. Please try again.");
    } finally {
      setUpdatingFavourite(false);
    }
  }

  return (
    <>
      <Head><title>Recipes • Iron Acre Gym</title></Head>
      <main className="container py-3" style={{ paddingBottom: 80, minHeight: "100vh" }}>
        <PageIntro eyebrow="Your fuel" title="Recipes" description="Find ideas for every meal and save your favourites."
          actions={<Link href="/nutrition-home" className={introActionClass}>Nutrition</Link>} />

        <div className="futuristic-card p-3 mb-3">
          <div className="d-flex flex-wrap align-items-center gap-2 justify-content-between">
            <div className="d-flex flex-wrap gap-2">
              {(["breakfast","lunch","dinner","snack"] as const).map(mt => (
                <button type="button" key={mt} className="btn-bxkr-outline" aria-pressed={mealType === mt} onClick={() => setMealType(mt)}>
                  {mt[0].toUpperCase() + mt.slice(1)}
                </button>
              ))}
            </div>
            <input className="form-control" aria-label="Search recipes" placeholder="Search recipes…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 0 }} />
          </div>
        </div>

        <section className="mb-3">
          {status === "unauthenticated" && <div className="futuristic-card p-3">Sign in to browse recipes.</div>}
          {status === "loading" && <div className="futuristic-card p-3" role="status">Loading recipes…</div>}
          {authed && listError && <div className="futuristic-card p-3" role="alert">Unable to load recipes. <button type="button" className="ia-btn ia-btn-muted" onClick={() => void retryList()}>Try again</button></div>}
          {authed && !listError && !listResp && <div className="futuristic-card p-3" role="status">Loading recipes…</div>}
          {authed && favLoadError && <div className="ia-inline-note-error mb-3" role="alert">Unable to load favourites. <button type="button" className="ia-btn ia-btn-muted" onClick={() => void mutateFavs()}>Try again</button></div>}
          {favouriteError && <div className="ia-inline-note-error mb-3" role="alert">{favouriteError}</div>}
          <div className="row g-2">
            {authed && !listError && recipes.map((r) => {
              const fav = favIds.has(r.id);
              return (
                <div key={r.id} className="col-12 col-sm-6 col-md-4 col-lg-3">
                  <div className="futuristic-card p-3 h-100">
                    <Link href={`/recipes/${r.id}`} className="text-decoration-none" style={{ color: "inherit", display: "block" }}>
                      {r.image ? (
                        <img src={r.image} alt={r.title} style={{ width: "100%", height: 140, objectFit: "cover", borderRadius: 12 }} />
                      ) : (
                        <div className="text-dim" style={{ height: 140, display:"flex", alignItems:"center", justifyContent:"center", border:"1px solid var(--bxkr-card-border)", borderRadius: 12 }}>
                          No image
                        </div>
                      )}
                      <div className="mt-3 fw-semibold" style={{ lineHeight: 1.2 }}>{r.title}</div>
                    </Link>

                    <div className="mt-2 d-flex align-items-start justify-content-between">
                      <div className="me-2">
                        <div className="text-dim" style={{ fontSize: 12 }}>
                          {Math.round(r.per_serving?.calories || 0)} kcal • P{Math.round(r.per_serving?.protein_g || 0)} • C{Math.round(r.per_serving?.carbs_g || 0)} • F{Math.round(r.per_serving?.fat_g || 0)}
                        </div>
                      </div>
                      <button
                        aria-label={fav ? "Remove from favourites" : "Add to favourites"}
                        aria-pressed={fav}
                        className="btn btn-sm btn-bxkr-outline"
                        style={{ borderRadius: 999, width: 44, height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                        disabled={!favResp || !!favLoadError || updatingFavourite}
                        onClick={() => toggleFav(r.id, !fav)}
                      >
                        <i className={`fas ${fav ? "fa-heart" : "fa-heart"}`} style={{ color: fav ? "#ff4d6d" : "#cfd7df" }} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            {authed && listResp && !listError && !recipes.length && <div className="text-dim">No recipes found.</div>}
          </div>
        </section>
      </main>
      <BottomNav />
    </>
  );
}
