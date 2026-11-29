import type { BillExtraction } from "./bill-schema";
import type { Check } from "./checks";
import { normalizeGstin } from "./gstin";
import { scanForInjection } from "./injection";
import type { Business, LedgerEntry } from "./types";

const n = (x: number | null | undefined) => Math.round((x ?? 0) * 100) / 100;
const sameGstin = (a: string | null, b: string | null) => !!a && !!b && normalizeGstin(a) === normalizeGstin(b);

/** Is this bill something the business sold (sale) or bought (purchase)? */
export function billDirection(bill: BillExtraction, business: Business): "sale" | "purchase" {
  if (sameGstin(bill.supplier.gstin, business.gstin)) return "sale";
  if (sameGstin(bill.buyer.gstin, business.gstin)) return "purchase";
  const own = business.name.toLowerCase().split(/\s+/)[0];
  if (own && bill.supplier.name?.toLowerCase().includes(own)) return "sale";
  return "purchase";
}

export interface EntryMeta {
  id: string;
  source: LedgerEntry["source"];
  createdAt: string;
  model?: string;
  latencyMs?: number;
}

export function entryFromBill(
  bill: BillExtraction,
  checks: Check[],
  itcRisk: string | null,
  business: Business,
  meta: EntryMeta,
): LedgerEntry {
  const kind = billDirection(bill, business);
  const party = kind === "sale" ? bill.buyer : bill.supplier;
  const injection = scanForInjection(bill);

  const reviewReasons: string[] = [];
  if (injection.length) reviewReasons.push("The bill contains text that tries to instruct the AI. Nothing was done because of it.");
  for (const c of checks) if (c.status === "fail") reviewReasons.push(`Check failed: ${c.label}${c.detail ? ` (${c.detail})` : ""}`);
  if (bill.confidence < 0.6) reviewReasons.push(`Low reading confidence (${Math.round(bill.confidence * 100)}%)`);
  if (bill.total == null) reviewReasons.push("Total could not be read");

  return {
    id: meta.id,
    kind,
    source: meta.source,
    documentType: bill.document_type,
    partyName: party.name,
    partyGstin: party.gstin ? normalizeGstin(party.gstin) : null,
    invoiceNo: bill.invoice_number,
    invoiceDate: bill.invoice_date,
    taxable: n(bill.taxable_value ?? (bill.total != null ? bill.total - n(bill.cgst) - n(bill.sgst) - n(bill.igst) - n(bill.cess) : 0)),
    cgst: n(bill.cgst),
    sgst: n(bill.sgst),
    igst: n(bill.igst),
    cess: n(bill.cess),
    total: n(bill.total),
    checks,
    itcRisk: kind === "purchase" ? itcRisk : null,
    injection,
    status: reviewReasons.length ? "needs_review" : "ok",
    reviewReasons,
    acceptedOn: null,
    agreedCreditDays: null,
    counterpartyIsMSE: false,
    paidOn: null,
    model: meta.model,
    latencyMs: meta.latencyMs,
    confidence: bill.confidence,
    createdAt: meta.createdAt,
  };
}

export const monthOf = (isoDate: string | null) => (isoDate ? isoDate.slice(0, 7) : null);
