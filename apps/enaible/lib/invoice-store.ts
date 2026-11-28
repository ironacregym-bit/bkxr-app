import { createHash } from "crypto";
import { adminDb, ApiError } from "./server-auth";
import { ENAIBLE_TENANTS_COLLECTION } from "./collections";
import { invoiceInputSchema, type Invoice, type InvoiceInput } from "./invoice-schemas";

export const INVOICE_AGENT_ID = "invoice-processor";

export function invoiceRefs(tenantId: string) {
  const tenant = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(tenantId);
  return {
    invoices: tenant.collection("enaible_invoice_agent_invoices"),
    references: tenant.collection("enaible_invoice_agent_references"),
    events: tenant.collection("enaible_invoice_agent_audit"),
  };
}

export function referenceKey(invoice: InvoiceInput) {
  return createHash("sha256").update(JSON.stringify([invoice.driver.toLowerCase(), invoice.reference.toLowerCase()])).digest("hex");
}

export function requireInvoicePilot(tenantId: string) {
  const allowed = process.env.ENAIBLE_FREE_TEST_TENANT_ID;
  if (!allowed || allowed !== tenantId) throw new ApiError(403, "The invoice agent is currently available only to the configured pilot organisation.");
}

export async function listInvoices(tenantId: string): Promise<Invoice[]> {
  const snapshot = await invoiceRefs(tenantId).invoices.where("tenantId", "==", tenantId).limit(501).get();
  if (snapshot.size > 500) throw new ApiError(409, "Invoice limit reached; pagination is not yet available.");
  const invoices = snapshot.docs.map((doc) => {
    const data = doc.data();
    const parsed = invoiceInputSchema.safeParse({
      driver: data.driver, reference: data.reference, date: data.date, currency: data.currency,
      amountMinor: data.amountMinor, details: data.details,
    });
    if (data.tenantId !== tenantId || data.agentId !== INVOICE_AGENT_ID || !parsed.success ||
        !["draft", "approved"].includes(data.status) || typeof data.createdAt !== "string" ||
        typeof data.createdBy !== "string" || !Number.isInteger(data.revision) || data.revision < 1 || data.revision > 1000000) throw new Error(`Invalid invoice record: ${doc.ref.path}`);
    return { id: doc.id, ...parsed.data, status: data.status as Invoice["status"], revision: data.revision, createdAt: data.createdAt, createdBy: data.createdBy };
  });
  return invoices.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
