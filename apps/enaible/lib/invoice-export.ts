import { formatAmount, type Invoice } from "./invoice-schemas";

function cell(value: string) {
  const guarded = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export function invoiceCsv(invoices: Invoice[]) {
  const rows = invoices.filter((invoice) => invoice.status === "approved").map((invoice) =>
    [invoice.driver, invoice.reference, invoice.date, invoice.currency, formatAmount(invoice.amountMinor), invoice.details]
      .map(cell).join(",")
  );
  return ["Driver,Invoice reference,Invoice date,Currency,Amount,Details", ...rows].join("\r\n") + "\r\n";
}
