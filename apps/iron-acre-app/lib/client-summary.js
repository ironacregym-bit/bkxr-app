// Builds the coach client list from persisted records. Pure so it can be tested without Firestore.
const DAY = 86_400_000;

const clean = (value) => (typeof value === "string" ? value.trim() : "");

function statusOf(user) {
  const subscription = clean(user.subscription_status).toLowerCase();
  if (subscription === "active") return "active";
  if (subscription === "trialing") return "trial";
  return "inactive";
}

/**
 * @param {Object} input
 * @param {{ id: string, data: Record<string, any> }[]} input.users documents keyed by email
 * @param {{ email: string, at: number }[]} input.completions completions from the last 30 days
 * @param {Set<string>} input.plannedEmails lowercased emails with a current workout or programme assignment
 * @param {number} input.now epoch milliseconds
 */
export function summariseClients({ users, completions, plannedEmails, now }) {
  const activity = new Map();
  for (const { email, at } of completions) {
    const key = clean(email).toLowerCase();
    const entry = activity.get(key) ?? { last7: 0, last30: 0, lastAt: 0 };
    if (at >= now - 30 * DAY && at <= now) {
      entry.last30 += 1;
      if (at >= now - 7 * DAY) entry.last7 += 1;
      entry.lastAt = Math.max(entry.lastAt, at);
    }
    activity.set(key, entry);
  }

  return users
    .filter(({ id }) => id.includes("@"))
    .map(({ id, data }) => {
      const stats = activity.get(id.toLowerCase());
      return {
        email: id,
        name: clean(data.display_name) || clean(data.name) || clean(data.profile?.name) || id,
        image: clean(data.image) || null,
        status: statusOf(data),
        sessions7d: stats?.last7 ?? 0,
        sessions30d: stats?.last30 ?? 0,
        lastSessionAt: stats?.lastAt ? new Date(stats.lastAt).toISOString() : null,
        hasPlan: plannedEmails.has(id.toLowerCase()),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const CLIENT_FILTERS = [
  { value: "all", label: "All clients", match: () => true },
  { value: "active", label: "Active", match: (client) => client.status === "active" },
  { value: "trial", label: "Trial", match: (client) => client.status === "trial" },
  { value: "inactive", label: "Inactive", match: (client) => client.status === "inactive" },
  { value: "unplanned", label: "Needs programming", match: (client) => !client.hasPlan },
];
