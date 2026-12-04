
// pages/shopping/[id].tsx
"use client";

import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { useEffect, useMemo, useState } from "react";
import BottomNav from "../../components/BottomNav";
import PageIntro, { introActionClass } from "../../components/iron-acre/PageIntro";

type Item = { id: string; name: string; qty?: number | null; unit?: string | null; done?: boolean };
type ListMeta = { id: string; name: string; people: number; created_at: string; updated_at: string };
type ListRecipesRow = { id: string; recipe_id: string; title?: string; people?: number; added_at: string };
type RecipeOption = { id: string; title: string; meal_type?: string; image?: string | null };

const fetcher = (u: string) => fetch(u).then((r) => {
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
});

export default function ShoppingListDetailPage() {
  const router = useRouter();
  const listId = typeof router.query.id === "string" ? router.query.id : "";

  const { status } = useSession();
  const authed = status === "authenticated";

  // Lists meta (to read list name)
  const { data: listsResp, error: listsError, mutate: mutateListMeta } = useSWR<{ lists: ListMeta[] }>(
    authed ? "/api/shopping/lists" : null,
    fetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 30_000 }
  );
  const listMeta = useMemo(
    () => (listsResp?.lists || []).find((x) => x.id === listId) || null,
    [listsResp, listId]
  );

  // Items tied to this list
  const { data: itemsResp, error: itemsError, mutate: mutateItems } = useSWR<{ items: Item[] }>(
    authed && listId ? `/api/shopping/list?list_id=${encodeURIComponent(listId)}` : null,
    fetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 30_000 }
  );
  const items = itemsResp?.items || [];

  // Meals attached to this list
  const { data: mealsResp, error: mealsError, mutate: mutateMeals } = useSWR<{ recipes: ListRecipesRow[] }>(
    authed && listId ? `/api/shopping/list-recipes?list_id=${encodeURIComponent(listId)}` : null,
    fetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 30_000 }
  );
  const meals = mealsResp?.recipes || [];

  // ----- Inline title edit -----
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState<string>(listMeta?.name || "");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // keep name in sync when meta changes
  useEffect(() => {
    if (listMeta) {
      setName(listMeta.name);
      setEditingName(false);
    }
  }, [listMeta?.id]);

  async function saveMeta() {
    if (!listId) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/shopping/lists", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: listId, name: name.trim() }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Failed to update list");
      await mutateListMeta();
      setEditingName(false);
      setMsg("List updated");
    } catch (e: any) {
      setMsg(e?.message || "Failed to update");
    } finally {
      setBusy(false);
    }
  }

  // ----- Add Food form (separate tile) -----
  const [foodName, setFoodName] = useState("");
  const [foodQty, setFoodQty] = useState("");
  const [foodUnit, setFoodUnit] = useState("");

  function numberOrNull(s: string): number | null {
    if (!s.trim()) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  async function addFood() {
    if (!listId) return;
    const n = foodName.trim();
    if (!n) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/shopping/list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "addFoods",
          list_id: listId,
          foods: [{ name: n, qty: numberOrNull(foodQty), unit: foodUnit.trim() || null }],
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Failed to add food");
      setFoodName("");
      setFoodQty("");
      setFoodUnit("");
      await mutateItems();
      setMsg("Food added");
    } catch (e: any) {
      setMsg(e?.message || "Failed to add food");
    } finally {
      setBusy(false);
    }
  }

  // ----- Add Recipe via simple, filtered UI -----
  const [recipeMealType, setRecipeMealType] = useState<"breakfast" | "lunch" | "dinner" | "snack">("breakfast");
  const [recipeSearch, setRecipeSearch] = useState("");
  const { data: recipesResp, error: recipesError, mutate: retryRecipes } = useSWR<{ recipes: RecipeOption[] }>(
    authed
      ? `/api/recipes/list?meal_type=${recipeMealType}&q=${encodeURIComponent(recipeSearch)}&limit=50`
      : null,
    fetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 30_000 }
  );
  const recipeOptions = useMemo(() => recipesResp?.recipes || [], [recipesResp]);
  const [selectedRecipeId, setSelectedRecipeId] = useState("");
  const [recipePeople, setRecipePeople] = useState("1");

  async function addRecipe() {
    if (!listId) return;
    const rid = selectedRecipeId.trim();
    if (!rid) return;
    const ppl = Math.max(1, Number(recipePeople) || 1);
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/shopping/list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "addRecipe", list_id: listId, recipe_id: rid, people: ppl }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Failed to add recipe");
      setSelectedRecipeId("");
      setRecipePeople("1");
      await Promise.all([mutateItems(), mutateMeals()]);
      setMsg("Recipe ingredients added");
    } catch (e: any) {
      setMsg(e?.message || "Failed to add recipe");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head>
        <title>Shopping List • Iron Acre Gym</title>
      </Head>
      <main className="container py-3" style={{ paddingBottom: 80, minHeight: "100vh" }}>
        <PageIntro eyebrow="Your fuel" title={listMeta?.name || "Shopping list"} description="Add food and recipes to your list."
          actions={<><Link href="/shopping" className={introActionClass}>All lists</Link><Link href="/nutrition-home" className={introActionClass}>Nutrition</Link></>} />

        {msg && <div className="alert alert-info">{msg}</div>}

        {status === "unauthenticated" ? (
          <div className="futuristic-card p-3">Sign in to view this shopping list.</div>
        ) : listsError || itemsError || mealsError ? (
          <div className="futuristic-card p-3" role="alert">Unable to load this shopping list. <button type="button" className="ia-btn ia-btn-muted" onClick={() => { void mutateListMeta(); void mutateItems(); void mutateMeals(); }}>Try again</button></div>
        ) : !listId || !listsResp || !itemsResp || !mealsResp ? (
          <div className="futuristic-card p-3" role="status">Loading shopping list…</div>
        ) : !listMeta ? (
          <div className="futuristic-card p-3">This shopping list was not found.</div>
        ) : <>
        <div className="futuristic-card p-3 mb-3">
          {!editingName ? (
            <button type="button" className="ia-btn ia-btn-muted" onClick={() => { setName(listMeta.name); setEditingName(true); }}>Rename list</button>
          ) : (
            <div className="d-flex flex-wrap gap-2">
              <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} aria-label="List name" style={{ flex: "1 1 180px", minWidth: 0 }} />
              <button type="button" className="ia-btn ia-btn-primary" onClick={saveMeta} disabled={busy || !name.trim()}>Save name</button>
              <button type="button" className="ia-btn ia-btn-muted" onClick={() => setEditingName(false)} disabled={busy}>Cancel</button>
            </div>
          )}
        </div>
        {/* Tile: Add Recipe to List (filtered + searchable) */}
        <div className="futuristic-card p-3 mb-3">
          <h6 className="mb-2" style={{ fontWeight: 700 }}>Add Recipe</h6>

          {/* Meal type filter */}
          <div className="d-flex flex-wrap mb-2" style={{ gap: 8 }}>
            {(["breakfast", "lunch", "dinner", "snack"] as const).map((mt) => (
              <button
                key={mt}
                type="button"
                className={`ia-btn ${recipeMealType === mt ? "ia-btn-primary" : "ia-btn-muted"} text-capitalize`}
                aria-pressed={recipeMealType === mt}
                onClick={() => { setRecipeMealType(mt); setSelectedRecipeId(""); }}
              >
                {mt}
              </button>
            ))}
          </div>
          {recipesError && <div className="ia-inline-note-error mb-2" role="alert">Unable to load recipes. <button type="button" className="ia-btn ia-btn-muted" onClick={() => void retryRecipes()}>Try again</button></div>}

          {/* Search + dropdown + people + add */}
          <div className="d-flex flex-wrap align-items-end" style={{ gap: 8 }}>
            <input
              className="form-control"
              aria-label="Search recipes"
              placeholder="Search recipe…"
              value={recipeSearch}
              onChange={(e) => { setRecipeSearch(e.target.value); setSelectedRecipeId(""); }}
              style={{ minWidth: 0, flex: "1 1 200px" }}
            />
            <select
              className="form-select"
              value={selectedRecipeId}
              onChange={(e) => setSelectedRecipeId(e.target.value)}
              style={{ minWidth: 0, flex: "1 1 200px" }}
              aria-label="Select recipe"
              disabled={!recipesResp || !!recipesError}
            >
              <option value="">Select a recipe…</option>
              {recipeOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
            <input
              className="form-control"
              type="number"
              min={1}
              placeholder="People"
              value={recipePeople}
              onChange={(e) => setRecipePeople(e.target.value)}
              style={{ width: 110 }}
              aria-label="People"
            />
            <button
              type="button"
              className="ia-btn ia-btn-primary"
              onClick={addRecipe}
              disabled={busy || !selectedRecipeId || !!recipesError || !recipeOptions.some((recipe) => recipe.id === selectedRecipeId)}
            >
              Add Recipe
            </button>
            <Link href="/recipes" className="btn btn-bxkr-outline btn-sm" style={{ borderRadius: 24 }}>
              Browse Recipes
            </Link>
          </div>
        </div>

        {/* Tile: Quick Add Food (separate) */}
        <div className="futuristic-card p-3 mb-3">
          <h6 className="mb-2" style={{ fontWeight: 700 }}>Quick Add Food</h6>
          <div className="d-flex flex-wrap align-items-end" style={{ gap: 8 }}>
            <input
              className="form-control"
              aria-label="Food name"
              placeholder="Food name"
              value={foodName}
              onChange={(e) => setFoodName(e.target.value)}
              style={{ minWidth: 0, flex: "1 1 180px" }}
            />
            <input
              className="form-control"
              aria-label="Food quantity"
              placeholder="Qty"
              value={foodQty}
              onChange={(e) => setFoodQty(e.target.value)}
              style={{ width: 100 }}
            />
            <input
              className="form-control"
              aria-label="Food unit"
              placeholder="Unit"
              value={foodUnit}
              onChange={(e) => setFoodUnit(e.target.value)}
              style={{ width: 120 }}
            />
            <button
              type="button"
              className="ia-btn ia-btn-primary"
              onClick={addFood}
              disabled={busy || !foodName.trim()}
            >
              Add Food
            </button>
          </div>
        </div>

        {/* Items */}
        <div className="futuristic-card p-3 mb-3">
          <h6 className="mb-2" style={{ fontWeight: 700 }}>Items</h6>
          {!items.length ? (
            <div className="text-dim">No items yet.</div>
          ) : (
            <ul className="list-unstyled m-0">
              {items.map((it) => (
                <li
                  key={it.id}
                  className="d-flex align-items-center justify-content-between"
                  style={{ padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}
                >
                  <div>
                    <div className="fw-semibold">{it.name}</div>
                    <div className="text-dim" style={{ fontSize: 12 }}>
                      {it.qty ?? "-"} {it.unit ?? ""}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Meals attached — no people count as requested */}
        <div className="futuristic-card p-3">
          <h6 className="mb-2" style={{ fontWeight: 700 }}>Meals on this List</h6>
          {!meals.length ? (
            <div className="text-dim">No meals attached yet.</div>
          ) : (
            <ul className="list-unstyled m-0">
              {meals.map((m) => (
                <li
                  key={m.id}
                  className="d-flex align-items-center justify-content-between"
                  style={{ padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}
                >
                  <div>
                    <div className="fw-semibold">{m.title || m.recipe_id}</div>
                  </div>
                  <Link
                    href={`/recipes/${m.recipe_id}`}
                    className="btn btn-bxkr-outline btn-sm"
                    style={{ borderRadius: 24 }}
                  >
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        </>}
      </main>
      <BottomNav />
    </>
  );
}
