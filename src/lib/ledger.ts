import type { BillExtraction } from "./bill-schema";
import type { Check } from "./checks";
import { isValidIsoDate, normalizeBillDate } from "./dates";
import { normalizeGstin } from "./gstin";
import { scanForInjection } from "./injection";
import type { Business, LedgerEntry } from "./types";

const n = (x: number | null | undefined) => Math.round((x ?? 0) * 100) / 100;
const sameGstin = (a: string | null, b: string | null) => !!a && !!b && normalizeGstin(a) === normalizeGstin(b);

/**
 * A business name in a comparable form: lower case, without "M/s", punctuation
 * and company suffixes ("Pvt Ltd", "Private Limited", "Ltd").
 */
export function normalizeBusinessName(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(^|\s)m\s*\/\s*s\b\.?/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ")
    .replace(/\b(private\s+limited|pvt\s+ltd|limited|ltd|pvt)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Is this bill something the business sold (sale) or bought (purchase)?
 * Decided by GSTIN; without one, a sale only when the supplier name is the
 * business's own name in full (many names share a first word like "Shree").
 */
export function billDirection(bill: BillExtraction, business: Business): "sale" | "purchase" {
  if (sameGstin(bill.supplier.gstin, business.gstin)) return "sale";
  if (sameGstin(bill.buyer.gstin, business.gstin)) return "purchase";
  const own = normalizeBusinessName(business.name);
  if (own && normalizeBusinessName(bill.supplier.name) === own) return "sale";
  return "purchase";
}

export interface EntryMeta {
  id: string;
  source: LedgerEntry["source"];
  createdAt: string;
  model?: string;
  latencyMs?: number;
  /** The real date today (IST), never the demo date. When given, implausible bill dates are flagged. */
  today?: string;
}

const STALE_MONTHS = 18;
const shiftIso = (iso: string, months: number, days: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d + days)).toISOString().slice(0, 10);
};

/** Review reasons for the bill date: unreadable, in the future (more than a day), or older than 18 months. */
export function dateReasons(invoiceDate: string | null, today?: string): string[] {
  if (!invoiceDate) return ["Bill date could not be read"];
  if (!isValidIsoDate(today)) return [];
  if (invoiceDate > shiftIso(today, 0, 1)) return ["Bill date looks wrong (in the future)"];
  if (invoiceDate < shiftIso(today, -STALE_MONTHS, 0)) return [`Bill date looks wrong (older than ${STALE_MONTHS} months)`];
  return [];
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
  const invoiceDate = normalizeBillDate(bill.invoice_date);

  const reviewReasons: string[] = [];
  if (injection.length) reviewReasons.push("The bill contains text that tries to instruct the AI. Nothing was done because of it.");
  for (const c of checks) if (c.status === "fail") reviewReasons.push(`Check failed: ${c.label}${c.detail ? ` (${c.detail})` : ""}`);
  if (bill.confidence < 0.6) reviewReasons.push(`Low reading confidence (${Math.round(bill.confidence * 100)}%)`);
  if (bill.total == null) reviewReasons.push("Total could not be read");
  reviewReasons.push(...dateReasons(invoiceDate, meta.today));

  return {
    id: meta.id,
    kind,
    source: meta.source,
    documentType: bill.document_type,
    partyName: party.name,
    partyGstin: party.gstin ? normalizeGstin(party.gstin) : null,
    invoiceNo: bill.invoice_number,
    invoiceDate,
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
