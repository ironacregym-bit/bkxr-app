import { z } from "zod";
import { adminDb, ApiError, type TenantContext } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION, isActiveTenant } from "./collections";
import { INVOICE_AGENT_ID } from "./invoice-store";

export const invoiceSetupSchema = z.object({
  companyName: z.string().trim().min(1).max(80),
  defaultCurrency: z.enum(["GBP", "EUR", "USD"]),
  referenceLabel: z.string().trim().min(1).max(50),
}).strict();

const recordSchema = z.object({
  tenantId: z.string().min(1),
  agentId: z.literal(INVOICE_AGENT_ID),
  subscribedAt: z.string().datetime(),
  subscribedBy: z.string().min(1),
  setup: invoiceSetupSchema.optional(),
}).strict();

export type InvoiceSetup = z.infer<typeof invoiceSetupSchema>;

function configRef(tenantId: string) {
  return adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId)
    .collection("enaible_invoice_agent_settings").doc("subscription");
}

function parseRecord(value: unknown, tenantId: string) {
  const parsed = recordSchema.safeParse(value);
  if (!parsed.success || parsed.data.tenantId !== tenantId) throw new Error("Invalid invoice agent subscription.");
  return parsed.data;
}

export async function getInvoiceSetup(tenantId: string) {
  const snapshot = await configRef(tenantId).get();
  if (!snapshot.exists) return { subscribed: false, setup: null };
  const record = parseRecord(snapshot.data(), tenantId);
  return { subscribed: true, setup: record.setup ?? null };
}

export async function updateInvoiceSetup(context: TenantContext, action: { action: "subscribe" } | { action: "setup"; setup: InvoiceSetup }) {
  const tenantRef = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId);
  const memberRef = tenantRef.collection("members").doc(context.uid);
  const ref = configRef(context.tenantId);
  await adminDb.runTransaction(async (tx) => {
    const [tenant, member, current] = await Promise.all([tx.get(tenantRef), tx.get(memberRef), tx.get(ref)]);
    const role = member.get("role");
    if (!tenant.exists || tenant.get("tenantId") !== context.tenantId || !isActiveTenant(tenant.get("status")) ||
        !member.exists || member.get("tenantId") !== context.tenantId || member.get("userId") !== context.uid ||
        (action.action === "subscribe" ? role !== "owner" : !["owner", "administrator"].includes(role))) {
      throw new ApiError(403, "Organisation access is no longer available.");
    }
    if (action.action === "subscribe") {
      if (current.exists) {
        parseRecord(current.data(), context.tenantId);
        return;
      }
      tx.create(ref, { tenantId: context.tenantId, agentId: INVOICE_AGENT_ID, subscribedAt: new Date().toISOString(), subscribedBy: context.uid });
      return;
    }
    if (!current.exists) throw new ApiError(409, "Subscribe to the invoice agent before completing setup.");
    parseRecord(current.data(), context.tenantId);
    tx.update(ref, { setup: action.setup });
  });
}
