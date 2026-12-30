import { isAdminUser } from "./trusted-admin";

// Each exception has its own authentication mechanism in its handler.
const externallyAuthenticated = new Set([
  "/api/billing/webhook",
  "/api/cron/daily-habits-reminder",
  "/api/cron/friday-checkin-reminder",
  "/api/cron/generate-recurring-sessions",
  "/api/cron/new-week-workouts-reminder",
  "/api/cron/weekly-booking-reminder",
  "/api/admin/notifications/daily-habits-nudge",
  "/api/admin/notifications/friday-checkin-reminder",
  "/api/admin/notifications/monday_kickoff",
  "/api/admin/notifications/prune-expired",
  "/api/admin/notifications/weekly",
  "/api/admin/subscriptions/enforce",
  "/api/notifications/cron/prune-expired",
  "/api/notify/cron/monday-kickoff",
  "/api/notify/emit",
  "/api/workflows/process",
]);

export function apiAccessPolicy(pathname: string, method: string): "external" | "member" | "admin" {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const nextAuthAction = /^\/api\/auth\/(?:csrf|providers|session|signin|signout|verify-request|error|_log)$/.test(path) ||
    /^\/api\/auth\/(?:callback|signin)\/[^/]+$/.test(path);
  const publicScheduleRead = method.toUpperCase() === "GET" &&
    (path === "/api/gyms/list" || path === "/api/schedule/upcoming");
  if (nextAuthAction || publicScheduleRead || externallyAuthenticated.has(path)) {
    return "external";
  }
  const write = !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
  if (
    path === "/api/health" ||
    path === "/api/admin" || path.startsWith("/api/admin/") ||
    path === "/api/agents" || path.startsWith("/api/agents/") ||
    path === "/api/programs/admin" || path.startsWith("/api/programs/admin/") ||
    path === "/api/workouts/admin" || path.startsWith("/api/workouts/admin/") ||
    path === "/api/referrals/payout/admin-list" ||
    path === "/api/referrals/payout/admin-update" ||
    (write && (path === "/api/supplements" || path.startsWith("/api/supplements/") || path === "/api/workout-blocks"))
  ) return "admin";
  return "member";
}

// The token role can be stale; admin handlers re-check it against the live session.
export function canAccessApi(policy: "member" | "admin", email: unknown, role?: unknown): 200 | 401 | 403 {
  if (typeof email !== "string" || !email.trim()) return 401;
  if (policy === "admin" && !isAdminUser({ email, role })) return 403;
  return 200;
}
