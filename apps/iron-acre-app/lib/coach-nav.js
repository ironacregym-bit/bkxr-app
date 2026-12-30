// Navigation and theming rules for the coach workspace.

/** Route patterns rebuilt on theme tokens; every other page stays on the legacy dark design. */
export const THEMED_ROUTES = [
  "/admin",
  "/admin/members",
  "/admin/members/[email]",
  "/admin/library",
  "/admin/coach-inbox",
  "/admin/community-memberships",
];

export const isThemedRoute = (route) => THEMED_ROUTES.includes(route);

/** The full-screen workout viewer keeps its own layout. */
export const isCoachRoute = (route) =>
  (route === "/admin" || route.startsWith("/admin/")) && !route.startsWith("/admin/viewer");
