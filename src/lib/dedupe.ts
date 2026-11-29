import { invoiceKey } from "./gst-recon";
import { normalizeGstin } from "./gstin";
import type { LedgerEntry } from "./types";

// A bill photographed twice (or a sample of a bill that is already in the demo
// books) must not be counted twice. Every existing entry counts, including
// sample bills and bills the owner left out.

const TOTAL_TOLERANCE = 1; // ₹1
const fold = (s: string | null) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const gstinOf = (e: Pick<LedgerEntry, "partyGstin">) => (e.partyGstin ? normalizeGstin(e.partyGstin) : "");
const closeTotal = (a: LedgerEntry, b: LedgerEntry) => Math.abs(a.total - b.total) <= TOTAL_TOLERANCE;

/**
 * Is `a` the same bill as `b`?
 * - Both have the party's GSTIN: same kind and GSTIN, and either the same
 *   (non-empty) invoice number, or the same date and total (a misread number).
 * - Neither has a GSTIN: same kind, party name (ignoring case and spacing),
 *   invoice number and date; with no invoice number on either, the totals
 *   must match too.
 */
export function sameBill(a: LedgerEntry, b: LedgerEntry): boolean {
  if (a.kind !== b.kind) return false;
  const ga = gstinOf(a);
  const gb = gstinOf(b);
  const ka = invoiceKey(a.invoiceNo);
  const kb = invoiceKey(b.invoiceNo);
  if (ga && gb) {
    if (ga !== gb) return false;
    if (ka && ka === kb) return true;
    return !!a.invoiceDate && a.invoiceDate === b.invoiceDate && closeTotal(a, b);
  }
  if (ga || gb) return false;
  const name = fold(a.partyName);
  if (!name || name !== fold(b.partyName)) return false;
  if (!a.invoiceDate || a.invoiceDate !== b.invoiceDate) return false;
  if (ka !== kb) return false;
  return ka ? true : closeTotal(a, b);
}

/** The existing entry this new one duplicates, if any. */
export function findDuplicate(entry: LedgerEntry, existing: LedgerEntry[]): LedgerEntry | undefined {
  return existing.find((e) => e.id !== entry.id && sameBill(entry, e));
}

/** What the bills API tells the app about the entry already in the books (K3). */
export const duplicateSummary = (e: LedgerEntry) => ({
  id: e.id, partyName: e.partyName, invoiceNo: e.invoiceNo, invoiceDate: e.invoiceDate, source: e.source, status: e.status,
});
