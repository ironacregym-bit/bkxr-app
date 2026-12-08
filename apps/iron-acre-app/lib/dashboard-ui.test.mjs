import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
async function loadComponent(path, mocks = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const mockRequire = (name) => {
    if (name in mocks) return mocks[name];
    if (name === "next/link") return { __esModule: true, default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) };
    if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
    return require(name);
  };
  new Function("require", "module", "exports", code)(mockRequire, module, module.exports);
  return module.exports;
}

const WorkoutCard = (await loadComponent("../components/iron-acre/IronAcreWorkoutCard.tsx")).default;
const NutritionCard = (await loadComponent("../components/iron-acre/IronAcreNutritionCard.tsx")).default;
const { filterExercises } = await loadComponent("../components/gym-create/ExerciseSelect.tsx");
const { selectedCompletion } = await loadComponent("../components/gymworkout/completionLookup.ts");
const PageIntro = (await loadComponent("../components/iron-acre/PageIntro.tsx")).default;
let currentSession;
const MorePage = (await loadComponent("../pages/more.tsx", {
  "next/head": { __esModule: true, default: ({ children }) => children },
  "next-auth/react": { useSession: () => ({ data: currentSession }) },
  "../components/BottomNav": { __esModule: true, default: () => null },
  "../components/iron-acre/PageIntro": { __esModule: true, default: PageIntro },
})).default;
let recipeResponses = {};
const RecipesPage = (await loadComponent("../pages/recipes/index.tsx", {
  "next/head": { __esModule: true, default: ({ children }) => children },
  "next-auth/react": { useSession: () => ({ status: "authenticated" }) },
  "swr": { __esModule: true, default: (key) => recipeResponses[key?.startsWith("/api/recipes/list") ? "list" : "favourites"] },
  "../../components/BottomNav": { __esModule: true, default: () => null },
  "../../components/iron-acre/PageIntro": { __esModule: true, default: PageIntro, introActionClass: "intro-action" },
})).default;
let checkinResponse;
const CheckInPage = (await loadComponent("../pages/checkin.tsx", {
  "next/head": { __esModule: true, default: ({ children }) => children },
  "next-auth/react": { useSession: () => ({ data: { user: { email: "member@example.test" } } }), getSession: () => null },
  "next/router": { useRouter: () => ({ isReady: true, query: {} }) },
  "swr": { __esModule: true, default: () => checkinResponse },
  "../components/BottomNav": { __esModule: true, default: () => null },
  "../components/BxkrBanner": { __esModule: true, default: ({ title }) => React.createElement("div", null, title) },
  "../components/iron-acre/PageIntro": { __esModule: true, default: PageIntro, introActionClass: "intro-action" },
})).default;
let shoppingResponses = {};
const ShoppingDetailPage = (await loadComponent("../pages/shopping/[id].tsx", {
  "next/head": { __esModule: true, default: ({ children }) => children },
  "next-auth/react": { useSession: () => ({ status: "authenticated" }) },
  "next/router": { useRouter: () => ({ query: { id: "list-1" } }) },
  "swr": { __esModule: true, default: (key) => shoppingResponses[key?.startsWith("/api/shopping/lists") ? "lists" : key?.startsWith("/api/shopping/list?") ? "items" : key?.startsWith("/api/shopping/list-recipes") ? "meals" : "recipes"] },
  "../../components/BottomNav": { __esModule: true, default: () => null },
  "../../components/iron-acre/PageIntro": { __esModule: true, default: PageIntro, introActionClass: "intro-action" },
})).default;
let nutritionResponses = {};
let nutritionFetcher;
const NutritionPage = (await loadComponent("../pages/nutrition.tsx", {
  "next-auth/react": { useSession: () => ({ status: "authenticated", data: { user: { email: "member@example.test" } } }), signIn: () => {} },
  "next/router": { useRouter: () => ({ query: {} }) },
  "swr": { __esModule: true, default: (key, fetcher) => {
    if (key?.startsWith("/api/nutrition/logs")) { nutritionFetcher = fetcher; return nutritionResponses.logs; }
    return key?.startsWith("/api/profile") ? nutritionResponses.profile : nutritionResponses.savedMeals;
  }, mutate: () => {} },
  "../components/BottomNav": { __esModule: true, default: () => null },
  "../components/GlobalNumericFocus": { __esModule: true, default: () => null },
  "../components/iron-acre/PageIntro": { __esModule: true, default: PageIntro },
  "../components/nutrition/MacrosCard": { __esModule: true, default: () => React.createElement("div", null, "Macro progress") },
  "../components/nutrition/NutritionMealsCard": { __esModule: true, default: () => React.createElement("div", null, "Meals") },
  "../components/nutrition/AddFoodSheet": { __esModule: true, default: () => null },
  "../components/nutrition/BarcodeScannerClient": { __esModule: true, default: () => null },
  "../components/nutrition/nutritionTheme": { NUTRITION_COLORS: {} },
  "../components/nutrition/AIImportButton": { __esModule: true, default: () => null },
  "../components/nutrition/AIImportModal": { __esModule: true, default: () => null },
})).default;
let rewardsSession;
let rewardsResponse;
let rewardsKey;
const RewardsPage = (await loadComponent("../pages/rewards.tsx", {
  "next/head": { __esModule: true, default: ({ children }) => children },
  "next-auth/react": { useSession: () => rewardsSession, signIn: () => {} },
  "swr": { __esModule: true, default: (key) => { rewardsKey = key; return rewardsResponse; } },
  "../components/BottomNav": { __esModule: true, default: () => null },
  "../components/iron-acre/PageIntro": { __esModule: true, default: PageIntro },
})).default;
let streakResponse;
const RewardsStreakCard = (await loadComponent("../components/iron-acre/RewardsStreakCard.tsx", {
  "swr": { __esModule: true, default: () => streakResponse },
})).default;
const base = {
  title: "Strength day", workout: null, workoutId: "", done: false,
  dateKey: "2026-12-04", weekDays: [], weekStartYMD: "2026-11-30",
  weekEndYMD: "2026-12-06", hasWorkoutToday: false,
};

test("root renders the Iron Acre dashboard and keeps signed-out visitors on the registration flow", async () => {
  let session = { status: "authenticated", data: { user: { email: "member@example.test", name: "Alex" } } };
  let effects = [];
  let stateIndex = 0;
  const requests = [];
  const redirects = [];
  const hooks = {
    useState(initial) { return [stateIndex++ === 0 ? true : initial, () => {}]; },
    useMemo(fn) { return fn(); },
    useEffect(fn) { effects.push(fn); },
  };
  const profile = { sex: "male", DOB: "1990-01-01", height_cm: 180, weight_kg: 80, goal_primary: "gain", activity_factor: 1.5 };
  const Home = (await loadComponent("../pages/index.tsx", {
    react: hooks,
    "next/head": { __esModule: true, default: ({ children }) => children },
    "next/router": { useRouter: () => ({ replace: (url) => redirects.push(url) }) },
    "next-auth/react": { useSession: () => session },
    swr: { __esModule: true, default: (key) => {
      requests.push(key);
      let data;
      if (key?.startsWith("/api/iron-acre/home-overview")) data = { days: [], nutritionToday: {} };
      else if (key?.startsWith("/api/profile?")) data = profile;
      else if (key === "/api/gyms/list") data = { gyms: [] };
      else if (key === "/api/strength/profile/get") data = { profile: {} };
      return { data, mutate: () => {} };
    } },
    "../components/BottomNav": { __esModule: true, default: () => null },
    "../components/NotificationsBanner": { __esModule: true, default: () => null },
    "../components/iron-acre/IronAcreHeader": { __esModule: true, default: () => React.createElement("div", null, "Dashboard header") },
    "../components/iron-acre/IronAcreWorkoutCard": { __esModule: true, default: () => React.createElement("div", null, "Workout card") },
    "../components/iron-acre/IronAcreNutritionCard": { __esModule: true, default: () => React.createElement("div", null, "Nutrition card") },
    "../components/iron-acre/IronAcreStrengthSummary": { __esModule: true, default: () => null },
    "../components/iron-acre/IronAcreClassesList": { __esModule: true, default: () => null },
    "../components/iron-acre/RewardsStreakCard": { __esModule: true, default: () => React.createElement("div", null, "Rewards streak") },
  })).default;
  let html = renderToStaticMarkup(React.createElement(Home));
  effects.forEach((effect) => effect());
  assert.match(html, /Dashboard header/);
  assert.match(html, /Workout card/);
  assert.match(html, /Nutrition card/);
  assert.match(html, /Rewards streak/);
  assert.deepEqual(redirects, []);

  session = { status: "unauthenticated", data: null };
  effects = [];
  stateIndex = 0;
  requests.length = 0;
  html = renderToStaticMarkup(React.createElement(Home));
  effects.forEach((effect) => effect());
  assert.equal(html, "");
  assert.deepEqual(redirects, ["/register"]);
  assert.ok(requests.every((key) => key === null));
});

test("the old dashboard URL redirects to the root without redirecting nested routes", async () => {
  const config = require("../next.config.js");
  const redirects = await config.redirects();
  assert.ok(redirects.some((route) =>
    route.source === "/iron-acre" && route.destination === "/" && route.permanent === false));
  assert.ok(!redirects.some((route) => route.source.startsWith("/iron-acre/")));
});

test("legacy users and duplicate recipe URLs point to their supported replacements", async () => {
  const redirects = await require("../next.config.js").redirects();
  assert.ok(redirects.some((route) =>
    route.source === "/admin/users" && route.destination === "/admin/members" && route.permanent === false));
  assert.ok(redirects.some((route) =>
    route.source === "/api/recipe/list" && route.destination === "/api/recipes/list" && route.permanent === false));
});

test("daily habits show saving, preserve edits on failure, and confirm successful saves", async () => {
  const slots = [];
  let index = 0;
  let effects = [];
  let data = { entry: null };
  let requestedFetcher;
  let resolveRequest;
  const originalFetch = globalThis.fetch;
  const hooks = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (value) => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useMemo(fn, deps) {
      const i = index++;
      if (!slots[i] || deps.some((value, n) => value !== slots[i].deps[n])) slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useEffect(fn, deps) {
      const i = index++;
      if (!slots[i] || deps.some((value, n) => value !== slots[i][n])) {
        slots[i] = deps;
        effects.push(fn);
      }
    },
  };
  const HabitPage = (await loadComponent("../pages/habit.tsx", {
    react: hooks,
    "next/head": { __esModule: true, default: ({ children }) => children },
    "next/router": { useRouter: () => ({ back() {} }) },
    "next-auth/react": { useSession: () => ({}), getSession: () => null },
    swr: { __esModule: true, default: (_key, fetcher) => {
      requestedFetcher = fetcher;
      return { data, isLoading: false, error: null, mutate: async (value) => { data = value; } };
    } },
    "../components/BottomNav": { __esModule: true, default: () => null },
    "../components/iron-acre/PageIntro": { __esModule: true, default: () => null },
  })).default;
  function render() {
    index = 0;
    effects = [];
    const tree = HabitPage();
    effects.forEach((effect) => effect());
    return tree;
  }
  function find(node, predicate) {
    if (!node || typeof node !== "object") return undefined;
    if (predicate(node)) return node;
    for (const child of React.Children.toArray(node.props?.children)) {
      const result = find(child, predicate);
      if (result) return result;
    }
  }
  const button = (tree, type) => find(tree, (node) => node.type === "button" && node.props.type === type);
  const text = (node) => React.Children.toArray(node.props.children).filter((part) => typeof part === "string").join("");
  try {
    globalThis.fetch = async () => ({ ok: false });
    render();
    await assert.rejects(requestedFetcher("/api/habits/logs"));
    let tree = render();
    assert.equal(button(tree, "submit").props.disabled, true);
    const habit = find(tree, (node) => node.type === "button" && node.props["aria-pressed"] === false);
    assert.ok(find(habit, (node) => node.props?.children === "Not yet"));
    habit.props.onClick();
    tree = render();
    assert.equal(button(tree, "submit").props.disabled, false);

    globalThis.fetch = () => new Promise((resolve) => { resolveRequest = resolve; });
    const form = find(tree, (node) => node.type === "form");
    const firstSave = form.props.onSubmit({ preventDefault() {} });
    tree = render();
    assert.equal(text(button(tree, "submit")), "Saving habits...");
    assert.equal(button(tree, "submit").props.disabled, true);
    resolveRequest({ ok: false });
    await firstSave;
    tree = render();
    assert.ok(find(tree, (node) => node.props?.role === "alert"));
    assert.equal(button(tree, "submit").props.disabled, false);
    assert.ok(find(tree, (node) => node.type === "button" && node.props["aria-pressed"] === true));

    const retry = find(tree, (node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    resolveRequest({ ok: true, json: async () => ({ entry: { step_count: true } }) });
    await retry;
    tree = render();
    tree = render();
    assert.equal(text(button(tree, "submit")), "Habits saved");
    assert.ok(find(tree, (node) => node.props?.role === "status" && node.props.children === "Your daily habits have been saved."));
    assert.equal(button(tree, "submit").props.disabled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rewards layout is visible signed out while personal data stays sign-in protected", () => {
  rewardsSession = { status: "unauthenticated", data: null };
  rewardsResponse = { data: undefined, mutate: () => {} };
  const signedOut = renderToStaticMarkup(React.createElement(RewardsPage));
  assert.equal(rewardsKey, null);
  assert.match(signedOut, /Day streak/);
  assert.match(signedOut, /Monthly performance/);
  assert.match(signedOut, /Monthly leaderboard/);
  assert.match(signedOut, /Sign in to see your own scores/);
  assert.doesNotMatch(signedOut, /No scores shared this month yet/);
  rewardsSession = { status: "authenticated", data: { user: { email: "member@example.test" } } };
  rewardsResponse = { data: { score: { points: 2, monthlyPoints: 2, streak: 2, bestStreak: 2, monthlyHistory: [] }, optedIn: false, entries: [] }, mutate: () => {} };
  const signedIn = renderToStaticMarkup(React.createElement(RewardsPage));
  assert.deepEqual(rewardsKey, ["/api/community/rewards", "member@example.test"]);
  assert.match(signedIn, /Join leaderboard/);
  assert.doesNotMatch(signedIn, /Check membership/);
});

test("home streak shows real reward values and reports loading failures", () => {
  streakResponse = { data: { score: { streak: 3, monthlyPoints: 7 } }, mutate: () => {} };
  const html = renderToStaticMarkup(React.createElement(RewardsStreakCard, { email: "member@example.test" }));
  assert.match(html, /3 day streak/);
  assert.match(html, /7 workout days this month/);
  assert.match(html, /href="\/rewards"/);
  streakResponse = { error: new Error("failed"), mutate: () => {} };
  const failed = renderToStaticMarkup(React.createElement(RewardsStreakCard, { email: "member@example.test" }));
  assert.match(failed, /Rewards unavailable/);
  assert.match(failed, /Retry rewards/);
  assert.doesNotMatch(failed, /0 day streak/);
});

test("rest days offer a real workout destination rather than a disabled link", () => {
  const html = renderToStaticMarkup(React.createElement(WorkoutCard, base));
  assert.match(html, /No workout scheduled today/);
  assert.match(html, /href="\/workout"/);
  assert.doesNotMatch(html, /href="#"/);
});

test("scheduled and completed workouts retain their date-specific destination", () => {
  const workout = { workout_id: "squat", workout_name: "Strength day", main: { name: "Main", order: 1, items: [{ type: "Single", exercise_id: "squat", sets: 3 }] } };
  const props = { ...base, workout, workoutId: "squat", hasWorkoutToday: true };
  const active = renderToStaticMarkup(React.createElement(WorkoutCard, props));
  assert.match(active, /href="\/gymworkout\/squat\?date=2026-12-04"/);
  assert.match(active, /Start workout/);
  assert.match(active, /Approx\. sets/);
  assert.match(renderToStaticMarkup(React.createElement(WorkoutCard, { ...props, done: true })), /View session/);
});

test("nutrition card distinguishes an empty diary from logged entries", () => {
  const data = { logged: false, entriesCount: 0, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  const empty = renderToStaticMarkup(React.createElement(NutritionCard, { nutritionToday: data }));
  assert.match(empty, /Nothing logged today yet/);
  assert.match(empty, /href="\/nutrition"/);
  assert.match(empty, /Log food/);
  const logged = renderToStaticMarkup(React.createElement(NutritionCard, { nutritionToday: { ...data, logged: true, entriesCount: 2 } }));
  assert.match(logged, /2 entries logged today/);
  assert.match(logged, /Open diary/);
});

test("food diary distinguishes loading and failure from an empty diary", async () => {
  nutritionResponses = { logs: { isLoading: true, mutate() {} }, profile: {}, savedMeals: {} };
  let html = renderToStaticMarkup(React.createElement(NutritionPage));
  assert.match(html, /Loading your food diary/);
  assert.doesNotMatch(html, /Macro progress|Meals/);
  nutritionResponses.logs = { error: new Error("failed"), mutate() {} };
  html = renderToStaticMarkup(React.createElement(NutritionPage));
  assert.match(html, /Could not load your food diary/);
  assert.doesNotMatch(html, /Macro progress|Meals/);
  nutritionResponses.logs = { data: { entries: {} }, mutate() {} };
  html = renderToStaticMarkup(React.createElement(NutritionPage));
  assert.match(html, /Could not load your food diary/);
  nutritionResponses.logs = { data: { entries: [] }, mutate() {} };
  html = renderToStaticMarkup(React.createElement(NutritionPage));
  assert.match(html, /Macro progress/);
  assert.match(html, /Meals/);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    await assert.rejects(() => nutritionFetcher("/api/nutrition/logs"), /500/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("exercise search keeps a selected exercise even when it does not match", () => {
  const exercises = [
    { id: "squat", exercise_name: "Squat", type: "Strength" },
    { id: "run", exercise_name: "Run", type: "Cardio" },
  ];
  assert.deepEqual(filterExercises(exercises, "cardio", "squat").map((item) => item.id), ["squat", "run"]);
  assert.deepEqual(filterExercises(exercises, "cardio", "").map((item) => item.id), ["run"]);
});

test("more menu links to the real check-in page and exposes admin to gym staff", () => {
  currentSession = { user: { name: "Alex", role: "gym" } };
  const html = renderToStaticMarkup(React.createElement(MorePage));
  assert.match(html, /href="\/checkin"/);
  assert.doesNotMatch(html, /href="\/check-ins"/);
  assert.match(html, /href="\/admin"/);
  assert.doesNotMatch(html, /default-avatar\.png/);
  currentSession = { user: { role: "user" } };
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(MorePage)), /href="\/admin"/);
});

test("more menu links to the private coach chat", () => {
  const html = renderToStaticMarkup(React.createElement(MorePage));
  assert.match(html, /href="\/coach-chat"/);
  assert.doesNotMatch(html, /wa\.me/);
});

test("recipe results distinguish loading, failures and empty results", () => {
  const mutate = () => {};
  recipeResponses = { list: { mutate }, favourites: { data: { favourites: [] }, mutate } };
  let html = renderToStaticMarkup(React.createElement(RecipesPage));
  assert.match(html, /Loading recipes/);
  assert.doesNotMatch(html, /No recipes found/);
  recipeResponses.list = { error: new Error("failed"), mutate };
  html = renderToStaticMarkup(React.createElement(RecipesPage));
  assert.match(html, /Unable to load recipes/);
  assert.doesNotMatch(html, /No recipes found/);
  recipeResponses.list = { data: { recipes: [] }, mutate };
  assert.match(renderToStaticMarkup(React.createElement(RecipesPage)), /No recipes found/);
});

test("recipe cards remain accessible and favourites wait for their own data", () => {
  const mutate = () => {};
  recipeResponses = {
    list: { data: { recipes: [{ id: "test", title: "Test recipe" }] }, mutate },
    favourites: { error: new Error("failed"), mutate },
  };
  const html = renderToStaticMarkup(React.createElement(RecipesPage));
  assert.match(html, /href="\/recipes\/test"/);
  assert.match(html, /Unable to load favourites/);
  assert.match(html, /aria-label="Add to favourites"[^>]*disabled/);
});

test("check-in is not editable until its existing data has loaded successfully", () => {
  const mutate = () => {};
  checkinResponse = { mutate };
  let html = renderToStaticMarkup(React.createElement(CheckInPage));
  assert.match(html, /Loading your check-in/);
  assert.doesNotMatch(html, /id="checkin-weight"/);
  checkinResponse = { error: new Error("failed"), mutate };
  html = renderToStaticMarkup(React.createElement(CheckInPage));
  assert.match(html, /Unable to load your check-in/);
  assert.doesNotMatch(html, /id="checkin-weight"/);
  checkinResponse = { data: { entry: null }, mutate };
  html = renderToStaticMarkup(React.createElement(CheckInPage));
  assert.match(html, /for="checkin-weight"/);
  assert.match(html, /id="checkin-weight"/);
});

test("shopping list distinguishes loading, failure, missing and empty lists", () => {
  const mutate = () => {};
  shoppingResponses = { lists: { mutate }, items: { mutate }, meals: { mutate }, recipes: { mutate } };
  let html = renderToStaticMarkup(React.createElement(ShoppingDetailPage));
  assert.match(html, /Loading shopping list/);
  assert.doesNotMatch(html, /No items yet/);
  shoppingResponses.items.error = new Error("failed");
  html = renderToStaticMarkup(React.createElement(ShoppingDetailPage));
  assert.match(html, /Unable to load this shopping list/);
  assert.doesNotMatch(html, /No items yet/);
  shoppingResponses = {
    lists: { data: { lists: [] }, mutate },
    items: { data: { items: [] }, mutate },
    meals: { data: { recipes: [] }, mutate },
    recipes: { error: new Error("failed"), mutate },
  };
  assert.match(renderToStaticMarkup(React.createElement(ShoppingDetailPage)), /shopping list was not found/);
  shoppingResponses.lists.data.lists.push({ id: "list-1", name: "Weekly", people: 1 });
  html = renderToStaticMarkup(React.createElement(ShoppingDetailPage));
  assert.match(html, /No items yet/);
  assert.match(html, /Unable to load recipes/);
  assert.match(html, /aria-label="Select recipe"[^>]*disabled/);
});

test("workout lookup only hydrates a valid completion for the selected day", () => {
  const completion = { id: "session", sets: [{ exercise_id: "squat", set: 1 }], completed_date: "2026-12-04T10:00:00.000Z" };
  assert.equal(selectedCompletion({ ok: true, last: null }, "2026-12-04"), null);
  assert.equal(selectedCompletion({ ok: true, last: completion }, "2026-12-04"), completion);
  assert.equal(selectedCompletion({ ok: true, last: completion }, "2026-12-03"), null);
  const seconds = Date.parse(completion.completed_date) / 1000;
  assert.equal(selectedCompletion({ ok: true, last: { ...completion, completed_date: { _seconds: seconds } } }, "2026-12-04").id, "session");
  assert.throws(() => selectedCompletion({ ok: false, last: null }, "2026-12-04"));
  assert.throws(() => selectedCompletion({ ok: true, last: { ...completion, sets: null } }, "2026-12-04"));
  assert.throws(() => selectedCompletion({ ok: true, last: { ...completion, completed_date: "bad" } }, "2026-12-04"));
});
