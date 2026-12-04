// File: pages/api/foods/search.ts
import type { NextApiRequest, NextApiResponse } from "next";
import firestore from "../../../lib/firestoreClient";
import { foodNumber, openFoodNutrients } from "../../../lib/food-catalog";

type Food = {
  id: string;
  code: string;
  name: string;
  brand: string;
  image: string | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  servingSize?: string | null;
};

type SearchResp = {
  foods: Food[];
  meta?: {
    q?: string;
    source?: "cache" | "live";
    timedOut?: boolean;
    tookMs?: number;
    count?: number;
    ukUpstreamCount?: number;
    globalUpstreamCount?: number;
    usedUKFilter?: boolean;
    warning?: string;
  };
};

function pickName(p: any, fallback: string) {
  return (
    String(p?.product_name_en || "").trim() ||
    String(p?.generic_name_en || "").trim() ||
    String(p?.product_name || "").trim() ||
    String(p?.generic_name || "").trim() ||
    fallback
  );
}

function normaliseQuery(q: string) {
  return String(q || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function clampPageSize(n: number) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v)) return 30;
  return Math.max(10, Math.min(50, v));
}

function mapProductsWithRaw(products: any[], fallbackQuery: string): Array<{ raw: any; food: Food }> {
  const out: Array<{ raw: any; food: Food }> = [];
  for (const p of products || []) {
    const code = String(p?.code || "").trim();
    if (!code) continue;

    const nutr = p?.nutriments || {};
    const nutrients = openFoodNutrients(nutr);
    if (!nutrients) continue;

    const food: Food = {
      id: code,
      code,
      name: pickName(p, fallbackQuery),
      brand: String(p?.brands || "Unknown"),
      image: p?.image_front_small_url || p?.image_front_url || null,
      ...nutrients,
      servingSize: p?.serving_size || null,
    };

    out.push({ raw: p, food });
  }
  return out;
}

// Heuristics to rank “English/UK-ish” items higher
function scoreProduct(p: any, mapped: Food, tokens: string[]) {
  let score = 0;

  const nameEn = String(p?.product_name_en || "").trim();
  const genericEn = String(p?.generic_name_en || "").trim();
  const hasEnglishField = Boolean(nameEn || genericEn);
  if (hasEnglishField) score += 10;

  const countries = Array.isArray(p?.countries_tags) ? p.countries_tags.join(" ") : String(p?.countries_tags || "");
  if (/united-kingdom|en:united-kingdom|gb/i.test(countries)) score += 8;

  const langs = Array.isArray(p?.languages_tags) ? p.languages_tags.join(" ") : String(p?.languages_tags || "");
  if (/\ben:english\b|\ben\b/i.test(langs)) score += 4;

  if (/^[\x00-\x7F]*$/.test(mapped.name)) score += 2;

  const n = mapped.name.toLowerCase();
  const penalties = ["blanc", "poulet", "dinde", "jambon", "rôti", "charcuterie", "pollo", "pechuga", "frango", "filet", "nature", "sans nitrite"];
  for (const w of penalties) if (n.includes(w)) score -= 1;

  if (mapped.image) score += 1;
  if (mapped.brand && mapped.brand !== "Unknown") score += 1;

  const tokenScore = tokens.reduce((acc, t) => acc + (n.includes(t) ? 1 : 0), 0);
  score += tokenScore * 3;

  const hasAnyMacros = Boolean(mapped.calories || mapped.protein || mapped.carbs || mapped.fat);
  if (hasAnyMacros) score += 1;

  return score;
}

async function fetchJSONWithTimeout(url: string, timeoutMs: number): Promise<{ data: any | null; timedOut: boolean }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "Accept-Language": "en-GB,en;q=0.9",
        "User-Agent": "IronAcre/1.0 (nutrition-search)",
      },
    });
    if (!r.ok) return { data: null, timedOut: false };
    const data = await r.json().catch(() => null);
    return { data, timedOut: false };
  } catch (e: any) {
    const aborted = e?.name === "AbortError";
    return { data: null, timedOut: aborted };
  } finally {
    clearTimeout(t);
  }
}

// Simple in-memory cache (works well on warm lambda instances)
type CacheEntry = { at: number; ttlMs: number; value: SearchResp };
const CACHE: Map<string, CacheEntry> = (globalThis as any).__FOODS_SEARCH_CACHE__ || new Map();
(globalThis as any).__FOODS_SEARCH_CACHE__ = CACHE;

function cacheGet(key: string): SearchResp | null {
  const hit = CACHE.get(key);
  if (!hit) return null;
  const age = Date.now() - hit.at;
  if (age > hit.ttlMs) {
    CACHE.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(
  key: string,
  value: SearchResp,
  ttlMs: number
) {
  CACHE.set(key, {
    at: Date.now(),
    ttlMs,
    value,
  });

  if (CACHE.size > 100) {
    const oldest = CACHE.keys().next().value;

    if (oldest) {
      CACHE.delete(oldest);
    }
  }
}

/**
 * OpenFoodFacts search docs recommend using advanced tag params for filters (e.g. countries) rather than ad-hoc query params.
 * See API/Read/Search parameters for tagtype/tag_contains/tag values. [2](https://wiki.openfoodfacts.org/API/Read/Search)
 * cc/lc are also supported to control country/language of the interface. [3](https://wiki.openfoodfacts.org/API/Read)
 */
function buildSearchUrl(opts: { q: string; pageSize: number; onlyUK: boolean }) {
  const params = new URLSearchParams();
  params.set("search_terms", opts.q);
  params.set("search_simple", "1");
  params.set("action", "process");
  params.set("json", "1");
  params.set("page_size", String(opts.pageSize));

  // Force English UI and GB context (does not guarantee product_name_en exists, but helps with localised fields).
  params.set("lc", "en");
  params.set("cc", "gb");

  // Limit response fields for speed (supported by OFF). [5](https://openfoodfacts.github.io/openfoodfacts-server/api/ref-cheatsheet/)[4](https://wiki.openfoodfacts.org/API_Fields)
  params.set(
    "fields",
    [
      "code",
      "product_name_en",
      "product_name",
      "generic_name_en",
      "generic_name",
      "brands",
      "image_front_small_url",
      "image_front_url",
      "nutriments",
      "countries_tags",
      "languages_tags",
      "serving_size",
    ].join(",")
  );

  // Proper country filtering using tag parameters
  if (opts.onlyUK) {
    params.set("tagtype_0", "countries");
    params.set("tag_contains_0", "contains");
    // OFF uses normalized tags, UK is typically "en:united-kingdom"
    params.set("tag_0", "en:united-kingdom");
  }

  return `https://world.openfoodfacts.org/cgi/search.pl?${params.toString()}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<SearchResp>) {
  const started = Date.now();

  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  const queryRaw = String(req.query.query || "").trim();
  const barcode = String(req.query.barcode || "").trim();

  try {
    // Barcode lookup first
    if (barcode && barcode.length >= 6) {
      const cacheKey = `barcode:${barcode}`;
      const cached = cacheGet(cacheKey);
      if (cached) {
        return res.status(200).json({
          ...cached,
          meta: { ...(cached.meta || {}), source: "cache", tookMs: Date.now() - started, count: cached.foods.length },
        });
      }

      const url = `https://world.openfoodfacts.org/api/v0/product/${encodeURIComponent(barcode)}.json`;
      const { data, timedOut } = await fetchJSONWithTimeout(url, 8000);

      if (!data || data.status !== 1 || !data.product) {
        const payload: SearchResp = { foods: [], meta: { q: barcode, source: "live", timedOut, tookMs: Date.now() - started, count: 0 } };
        cacheSet(cacheKey, payload, 10 * 60_000);
        return res.status(200).json(payload);
      }

      const p = data.product;
      const food = mapProductsWithRaw([{ ...p, code: p.code || barcode }], "Unknown")[0]?.food;

      const payload: SearchResp = {
        foods: food ? [food] : [],
        meta: { q: barcode, source: "live", timedOut, tookMs: Date.now() - started, count: food ? 1 : 0 },
      };
      cacheSet(cacheKey, payload, 60 * 60_000);
      return res.status(200).json(payload);
    }

    const q = normaliseQuery(queryRaw);
    if (!q || q.length < 3) {
      return res.status(200).json({ foods: [], meta: { q, source: "live", tookMs: Date.now() - started, count: 0 } });
    }

    const cacheKey = `q:${q}`;
    const cached = cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json({
        ...cached,
        meta: { ...(cached.meta || {}), source: "cache", tookMs: Date.now() - started, count: cached.foods.length },
      });
    }

    let localFoods: Food[] = [];
    let localFailed = false;
    
    try {
      const searchToken = q.split(" ")[0];
    
      const localSnap = await firestore
        .collection("foods")
        .where("search_terms", "array-contains", searchToken)
        .limit(15)
        .get();
    
      localFoods = localSnap.docs.flatMap((doc) => {
        const d = doc.data();
        const calories = foodNumber(d.calories);
        const protein = foodNumber(d.protein);
        const carbs = foodNumber(d.carbs);
        const fat = foodNumber(d.fat);
        if (calories === null || protein === null || carbs === null || fat === null) return [];
        const name = String(d.name || "");
        const brand = String(d.brand || "");
        if (!q.split(" ").every((token) => `${name} ${brand}`.toLowerCase().includes(token))) return [];
        return [{
          id: String(d.code || doc.id),
          code: String(d.code || doc.id),
          name,
          brand,
          image: d.image || null,
          calories,
          protein,
          carbs,
          fat,
          servingSize: d.servingSize || null,
        }];
      });
    } catch (err) {
      console.error("[foods/local-search]", err);
      localFailed = true;
    }
    
    const pageSize = clampPageSize(
      Number(req.query.page_size || 15)
    );
    const tokens = q.split(" ").filter(Boolean).slice(0, 5);

    const urlUK = buildSearchUrl({ q, pageSize, onlyUK: true });
    const ukRes = await fetchJSONWithTimeout(urlUK, 6000);
    const productsUK: any[] = Array.isArray(ukRes.data?.products) ? ukRes.data.products : [];
    const ukPairs = mapProductsWithRaw(productsUK, q);

    const globalTimedOut = false;
    const globalPairs: Array<{ raw: any; food: Food }> = [];
    const productsGlobalCount = 0;
    // Merge + dedupe by code
    const mergedMap = new Map<string, { raw: any; food: Food }>();
    for (const x of ukPairs) if (!mergedMap.has(x.food.code)) mergedMap.set(x.food.code, x);
    for (const x of globalPairs) if (!mergedMap.has(x.food.code)) mergedMap.set(x.food.code, x);

    const merged = Array.from(mergedMap.values());
    merged.sort((A, B) => scoreProduct(B.raw, B.food, tokens) - scoreProduct(A.raw, A.food, tokens));

    if (!ukRes.data && !localFoods.length) {
      return res.status(ukRes.timedOut ? 504 : 502).json({
        foods: [], meta: { q, source: "live", timedOut: ukRes.timedOut, tookMs: Date.now() - started, count: 0 },
      });
    }
    const foodsByCode = new Map<string, Food>();
    for (const food of [...localFoods, ...merged.map((x) => x.food)]) {
      if (!foodsByCode.has(food.code)) foodsByCode.set(food.code, food);
    }
    const foods = Array.from(foodsByCode.values());
    
    const timedOut = Boolean(ukRes.timedOut || globalTimedOut);

    const payload: SearchResp = {
      foods,
      meta: {
        q,
        source: "live",
        timedOut,
        tookMs: Date.now() - started,
        count: foods.length,
        ukUpstreamCount: productsUK.length,
        globalUpstreamCount: productsGlobalCount,
        usedUKFilter: true,
        ...(localFailed || !ukRes.data ? {
          warning: localFailed ? "Local food search is unavailable; showing online results." : "Online food search is unavailable; showing local results.",
        } : {}),
      },
    };

    const ttl = q.length <= 4
      ? 30 * 60_000
      : 60 * 60_000;
    if (ukRes.data && !localFailed) cacheSet(cacheKey, payload, ttl);

    return res.status(200).json(payload);
  } catch (err) {
    console.error("[foods/search] error:", err);
    return res.status(500).json({ foods: [], meta: { source: "live", tookMs: Date.now() - started, count: 0 } });
  }
}
