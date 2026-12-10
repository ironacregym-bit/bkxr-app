import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { adminDb, ApiError, requireRole, requireTenantContext, sendApiError } from "@/lib/server-auth";
import { invoiceApprovalSchema, invoiceCreateSchema, invoiceDeleteSchema, invoiceInputSchema, invoiceUpdateSchema } from "@/lib/invoice-schemas";
import { invoiceRefs, INVOICE_AGENT_ID, listInvoices, referenceKey, requireInvoicePilot } from "@/lib/invoice-store";
import { getInvoiceSetup } from "@/lib/invoice-setup";
import { ENAIBLE_TENANTS_COLLECTION } from "@/lib/collections";

const noQuery = z.object({}).strict();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const context = await requireTenantContext(req, res);
    requireRole(context, ["owner", "administrator"]);
    if (!noQuery.safeParse(req.query).success) return res.status(400).json({ error: "Invalid request." });
    const { invoices, references, events } = invoiceRefs(context.tenantId);
    if (req.method === "GET") {
      const { subscribed } = await getInvoiceSetup(context.tenantId);
      const canWrite = subscribed && Boolean(process.env.ENAIBLE_FREE_TEST_TENANT_ID && process.env.ENAIBLE_FREE_TEST_TENANT_ID === context.tenantId);
      return res.status(200).json({
        invoices: await listInvoices(context.tenantId),
        canWrite,
        aiAvailable: Boolean(canWrite && process.env.ENAIBLE_INVOICE_GEMINI_ENABLED === "true" && process.env.GEMINI_API_KEY),
      });
    }
    if (!["POST", "PATCH", "PUT", "DELETE"].includes(req.method || "")) {
      res.setHeader("Allow", "GET, POST, PATCH, PUT, DELETE");
      return res.status(405).json({ error: "Method not allowed" });
    }
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) return res.status(415).json({ error: "Content-Type must be application/json" });
    if (req.method !== "DELETE") {
      requireInvoicePilot(context.tenantId);
      if (!(await getInvoiceSetup(context.tenantId)).subscribed) throw new ApiError(403, "An invoice agent subscription is required.");
    }
    const now = new Date().toISOString();
    const audit = (action: string, invoiceId: string) => ({
      tenantId: context.tenantId, agentId: INVOICE_AGENT_ID, invoiceId, action, actorId: context.uid, createdAt: now,
    });
    if (req.method === "POST") {
      const parsed = invoiceCreateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid invoice details." });
      const doc = invoices.doc();
      const reference = references.doc(referenceKey(parsed.data.invoice));
      const counter = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_invoice_agent_settings").doc("count");
      await adminDb.runTransaction(async (tx) => {
        const [existing, countDoc] = await Promise.all([tx.get(reference), tx.get(counter)]);
        if (existing.exists) throw new ApiError(409, "An invoice with this driver and reference already exists.");
        const count = countDoc.exists ? countDoc.get("count") : 0;
        if ((countDoc.exists && countDoc.get("tenantId") !== context.tenantId) || !Number.isInteger(count) || count < 0) throw new Error("Invalid invoice counter.");
        if (count >= 500) throw new ApiError(409, "The pilot is limited to 500 invoices.");
        tx.create(reference, { tenantId: context.tenantId, agentId: INVOICE_AGENT_ID, invoiceId: doc.id });
        tx.set(counter, { tenantId: context.tenantId, agentId: INVOICE_AGENT_ID, count: count + 1 });
        tx.create(doc, { ...parsed.data.invoice, tenantId: context.tenantId, agentId: INVOICE_AGENT_ID, status: "draft", revision: 1, createdAt: now, createdBy: context.uid, updatedAt: now });
        tx.create(events.doc(), audit("created", doc.id));
      });
      return res.status(201).json({ id: doc.id });
    }
    if (req.method === "PATCH") {
      const parsed = invoiceUpdateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid invoice details." });
      const doc = invoices.doc(parsed.data.id);
      await adminDb.runTransaction(async (tx) => {
        const current = await tx.get(doc);
        const data = current.data();
        if (!current.exists || data?.tenantId !== context.tenantId || data.agentId !== INVOICE_AGENT_ID) throw new ApiError(404, "Invoice not found.");
        if (data.status !== "draft") throw new ApiError(409, "Approved invoices cannot be changed.");
        if (data.revision !== parsed.data.revision || data.revision >= 1000000) throw new ApiError(409, "Invoice changed. Refresh and review it again.");
        const old = invoiceInputSchema.safeParse({ driver: data.driver, reference: data.reference, date: data.date, currency: data.currency, amountMinor: data.amountMinor, details: data.details });
        if (!old.success) throw new Error("Invalid stored invoice.");
        const oldKey = referenceKey(old.data);
        const newKey = referenceKey(parsed.data.invoice);
        const oldRef = references.doc(oldKey);
        const newRef = references.doc(newKey);
        const [existingOld, existingNew] = await Promise.all([tx.get(oldRef), oldKey === newKey ? Promise.resolve(null) : tx.get(newRef)]);
        if (!existingOld.exists || existingOld.get("tenantId") !== context.tenantId || existingOld.get("invoiceId") !== doc.id) throw new Error("Invalid invoice reference index.");
        if (existingNew?.exists) throw new ApiError(409, "An invoice with this driver and reference already exists.");
        if (oldKey !== newKey) {
          tx.delete(oldRef);
          tx.create(newRef, { tenantId: context.tenantId, agentId: INVOICE_AGENT_ID, invoiceId: doc.id });
        }
        tx.update(doc, { ...parsed.data.invoice, revision: data.revision + 1, updatedAt: now, updatedBy: context.uid });
        tx.create(events.doc(), audit("updated", doc.id));
      });
      return res.status(200).json({ ok: true });
    }
    const parsed = (req.method === "DELETE" ? invoiceDeleteSchema : invoiceApprovalSchema).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid invoice ID." });
    const doc = invoices.doc(parsed.data.id);
    if (req.method === "DELETE") {
      const counter = adminDb.collection(ENAIBLE_TENANTS_COLLECTION).doc(context.tenantId).collection("enaible_invoice_agent_settings").doc("count");
      await adminDb.runTransaction(async (tx) => {
        const [current, countDoc] = await Promise.all([tx.get(doc), tx.get(counter)]);
        const data = current.data();
        if (!current.exists || data?.tenantId !== context.tenantId || data.agentId !== INVOICE_AGENT_ID) throw new ApiError(404, "Invoice not found.");
        const invoice = invoiceInputSchema.safeParse({ driver: data.driver, reference: data.reference, date: data.date, currency: data.currency, amountMinor: data.amountMinor, details: data.details });
        if (!invoice.success) throw new Error("Invalid stored invoice.");
        const ref = references.doc(referenceKey(invoice.data));
        const index = await tx.get(ref);
        const count = countDoc.get("count");
        if (!index.exists || index.get("tenantId") !== context.tenantId || index.get("invoiceId") !== doc.id ||
            !countDoc.exists || countDoc.get("tenantId") !== context.tenantId || !Number.isInteger(count) || count < 1) throw new Error("Invalid invoice index or counter.");
        tx.delete(doc);
        tx.delete(ref);
        tx.update(counter, { count: count - 1 });
        tx.create(events.doc(), audit("deleted", doc.id));
      });
      return res.status(200).json({ ok: true });
    }
    await adminDb.runTransaction(async (tx) => {
      const current = await tx.get(doc);
      const data = current.data();
      if (!current.exists || data?.tenantId !== context.tenantId || data.agentId !== INVOICE_AGENT_ID) throw new ApiError(404, "Invoice not found.");
      if (data.status !== "draft") throw new ApiError(409, "Invoice has already been approved.");
      const approval = invoiceApprovalSchema.parse(parsed.data);
      if (data.revision !== approval.revision || data.revision >= 1000000) throw new ApiError(409, "Invoice changed. Refresh and review it again.");
      const invoice = invoiceInputSchema.safeParse({ driver: data.driver, reference: data.reference, date: data.date, currency: data.currency, amountMinor: data.amountMinor, details: data.details });
      if (!invoice.success) throw new Error("Invalid stored invoice.");
      tx.update(doc, { status: "approved", revision: data.revision + 1, approvedAt: now, approvedBy: context.uid });
      tx.create(events.doc(), audit("approved", doc.id));
    });
    return res.status(200).json({ status: "approved" });
  } catch (error) {
    return sendApiError(res, error, "Could not manage invoices");
  }
}
