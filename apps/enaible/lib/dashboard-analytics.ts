import { z } from "zod";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { dashboardSettingsSchema, type DashboardMetrics, type DashboardSettings } from "./dashboard-schemas";
import { getAgentSubscription } from "./agent-subscription";
import { getInvoiceSetup } from "./invoice-setup";
import { adminDb, ApiError, type TenantContext } from "./server-auth";

const agentIds = ["workout-builder", "invoice-processor"] as const;
type DashboardAgent = typeof agentIds[number];
const executionSchema = z.object({
  tenantId: z.string().min(1),
  agentId: z.enum(agentIds),
  executionId: z.string().min(1),
  status: z.enum(["running", "succeeded", "failed"]),
  startedAt: z.string().datetime(),
}).passthrough();
const storedSettingsSchema = dashboardSettingsSchema.extend({
  tenantId: z.string().min(1),
  updatedAt: z.string().datetime(),
  updatedBy: z.string().min(1),
}).strict();
type Execution = z.infer<typeof executionSchema>;
const maxRunsPerAgent = 5000;

function tenantRef(tenantId: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId);
}

function settingsRef(tenantId: string) {
  return tenantRef(tenantId).collection("enaible_dashboard_settings").doc("savings");
}

async function readSettings(tenantId: string): Promise<DashboardSettings | null> {
  const snapshot = await settingsRef(tenantId).get();
  if (!snapshot.exists) return null;
  const parsed = storedSettingsSchema.safeParse(snapshot.data());
  if (!parsed.success || parsed.data.tenantId !== tenantId) throw new Error("Invalid dashboard savings settings");
  return {
    minutesSavedPerRun: parsed.data.minutesSavedPerRun,
    hourlyCostMinor: parsed.data.hourlyCostMinor,
    currency: parsed.data.currency,
  };
}

export function summariseExecutions(
  tenantId: string,
  days: 7 | 30 | 90,
  now: Date,
  records: { id: string; data: unknown }[],
  allowedAgents: DashboardAgent[],
  settings: DashboardSettings | null,
  canManageSettings: boolean,
): DashboardMetrics {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - days * 86_400_000);
  const series: DashboardMetrics["series"] = Array.from({ length: days }, (_, i) => ({
    date: new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10), runs: 0, succeeded: 0, failed: 0,
  }));
  let succeeded = 0, failed = 0, running = 0;
  for (const record of records) {
    const parsed = executionSchema.safeParse(record.data);
    if (!parsed.success || parsed.data.tenantId !== tenantId || parsed.data.executionId !== record.id ||
        !allowedAgents.includes(parsed.data.agentId)) throw new Error("Invalid dashboard execution");
    const run: Execution = parsed.data;
    const started = Date.parse(run.startedAt);
    if (started < start.getTime() || started >= end.getTime() || started > now.getTime()) {
      throw new Error("Dashboard execution is outside the reporting period");
    }
    const bucket = series[Math.floor((started - start.getTime()) / 86_400_000)];
    bucket.runs++;
    if (run.status === "succeeded") { succeeded++; bucket.succeeded++; }
    else if (run.status === "failed") { failed++; bucket.failed++; }
    else running++;
  }
  const minutes = settings ? succeeded * settings.minutesSavedPerRun : null;
  return {
    tenantId, days, from: start.toISOString(), to: now.toISOString(), runs: records.length,
    succeeded, failed, running,
    successRate: succeeded + failed ? succeeded / (succeeded + failed) : null,
    series,
    savings: minutes === null || !settings ? null : {
      minutes,
      amountMinor: canManageSettings ? Math.round(minutes * settings.hourlyCostMinor / 60) : null,
      currency: canManageSettings ? settings.currency : null,
    },
    settings: canManageSettings ? settings : null,
    canManageSettings,
  };
}

export async function getDashboardMetrics(context: TenantContext, days: 7 | 30 | 90, now = new Date()) {
  const canManageSettings = ["owner", "administrator"].includes(context.role);
  const agents: DashboardAgent[] = [];
  if ((await getAgentSubscription(context.tenantId, "workout-builder")).canWrite) agents.push("workout-builder");
  if (canManageSettings && process.env.ENAIBLE_FREE_TEST_TENANT_ID === context.tenantId &&
      (await getInvoiceSetup(context.tenantId)).subscribed) agents.push("invoice-processor");
  const settings = await readSettings(context.tenantId);
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - days * 86_400_000);
  const collection = tenantRef(context.tenantId).collection("enaible_agent_executions");
  const snapshots = await Promise.all(agents.map((agentId) => collection
    .where("tenantId", "==", context.tenantId)
    .where("agentId", "==", agentId)
    .where("startedAt", ">=", start.toISOString())
    .where("startedAt", "<=", now.toISOString())
    .orderBy("startedAt", "asc")
    .limit(maxRunsPerAgent + 1).get()));
  const records = snapshots.flatMap((snapshot) => {
    if (snapshot.size > maxRunsPerAgent) throw new ApiError(409, "Too many runs for this period. Choose a shorter period.");
    return snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
  });
  return summariseExecutions(context.tenantId, days, now, records, agents, settings, canManageSettings);
}

export async function saveDashboardSettings(context: TenantContext, settings: DashboardSettings) {
  const tenant = tenantRef(context.tenantId);
  await adminDb.runTransaction(async (tx) => {
    const [organization, member] = await Promise.all([tx.get(tenant), tx.get(tenant.collection("members").doc(context.uid))]);
    if (!organization.exists || organization.get("tenantId") !== context.tenantId || !isActiveTenant(organization.get("status")) ||
        !member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
        !["owner", "administrator"].includes(member.get("role"))) {
      throw new ApiError(403, "Organisation access is no longer available.");
    }
    tx.set(settingsRef(context.tenantId), { ...settings, tenantId: context.tenantId, updatedAt: new Date().toISOString(), updatedBy: context.uid });
  });
}
