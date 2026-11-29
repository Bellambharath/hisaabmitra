import { isLive } from "./business";
import { isValidIsoDate } from "./dates";
import { normalizeGstin } from "./gstin";
import { monthOf } from "./ledger";
import type { Gstr2b, LedgerEntry } from "./types";

// Plain-code GST maths. No AI here: every rupee below is reproducible and tested.

export interface TaxHeads { igst: number; cgst: number; sgst: number; cess: number }
const zero = (): TaxHeads => ({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
const r2 = (x: number) => Math.round(x * 100) / 100;
const add = (a: TaxHeads, b: TaxHeads): TaxHeads => ({ igst: a.igst + b.igst, cgst: a.cgst + b.cgst, sgst: a.sgst + b.sgst, cess: a.cess + b.cess });
const round = (t: TaxHeads): TaxHeads => ({ igst: r2(t.igst), cgst: r2(t.cgst), sgst: r2(t.sgst), cess: r2(t.cess) });
const heads = (x: { igst: number; cgst: number; sgst: number; cess: number }): TaxHeads => ({ igst: x.igst, cgst: x.cgst, sgst: x.sgst, cess: x.cess });
export const taxTotal = (t: TaxHeads) => r2(t.igst + t.cgst + t.sgst + t.cess);

/** Invoice numbers are written inconsistently ("INV/0042", "inv-42"); compare a canonical form. */
export function invoiceKey(raw: string | null): string {
  const tokens = (raw ?? "").toUpperCase().match(/[A-Z]+|\d+/g) ?? [];
  return tokens.map((t) => (/^\d+$/.test(t) ? String(Number(t)) : t)).join("|");
}

export type ReconStatus =
  | "matched"
  | "value_mismatch"
  | "missing_in_2b"
  | "missing_in_books"
  | "itc_not_available"
  | "needs_review";

export interface ReconRow {
  status: ReconStatus;
  entryId: string | null;
  supplierName: string | null;
  supplierGstin: string | null;
  invoiceNo: string | null;
  books: TaxHeads | null;
  portal: TaxHeads | null;
  taxableBooks: number | null;
  taxablePortal: number | null;
  claimable: TaxHeads;
  message: string;
}

export interface ReconResult {
  period: string;
  rows: ReconRow[];
  itcInBooks: TaxHeads;
  itcClaimable: TaxHeads;
  itcAtRisk: number;
  /**
   * Part of itcAtRisk the owner can still get by chasing the supplier: on
   * value_mismatch and missing_in_2b rows, book tax minus what is claimable now
   * (the supplier amends or files GSTR-1, and the credit appears in GSTR-2B).
   */
  itcRecoverable: number;
  /**
   * Part of itcAtRisk that is held back on purpose: the full book tax of
   * tax-invoice purchases on needs_review rows (unverified or suspicious bills)
   * and itc_not_available rows (ineligible, or GSTR-2B says no ITC). Non-tax
   * invoices (cash memos etc.) are not in itcInBooks, so they count here as 0.
   * Invariant: itcRecoverable + itcBlocked === itcAtRisk (within ₹0.01).
   */
  itcBlocked: number;
  counts: Record<ReconStatus, number>;
}

const TOLERANCE = 1; // ₹1 rounding

function diffHeads(a: TaxHeads, b: TaxHeads) {
  return (["igst", "cgst", "sgst", "cess"] as const).filter((k) => Math.abs(a[k] - b[k]) > TOLERANCE);
}
const minHeads = (a: TaxHeads, b: TaxHeads): TaxHeads => ({
  igst: Math.min(a.igst, b.igst), cgst: Math.min(a.cgst, b.cgst), sgst: Math.min(a.sgst, b.sgst), cess: Math.min(a.cess, b.cess),
});

/**
 * Matches purchase bills in the books against GSTR-2B for one period and
 * works out how much input tax credit can safely be claimed.
 * Conservative rule: claim only what both the bill and GSTR-2B support.
 * Bills the owner left out of the books (excluded) are ignored entirely.
 */
export function reconcile(entries: LedgerEntry[], gstr2b: Gstr2b | null, period: string): ReconResult {
  const purchases = entries.filter((e) => isLive(e) && e.kind === "purchase" && monthOf(e.invoiceDate) === period);
  const records = (gstr2b?.period === period ? gstr2b.records : []).map((r, i) => ({ r, i, used: false }));
  const rows: ReconRow[] = [];

  const findRecord = (e: LedgerEntry) => {
    if (!e.partyGstin) return undefined;
    const g = normalizeGstin(e.partyGstin);
    const key = invoiceKey(e.invoiceNo);
    return (
      records.find((x) => !x.used && x.r.supplierGstin === g && invoiceKey(x.r.invoiceNo) === key) ??
      // Same supplier and same total when the invoice number was misread
      records.find((x) => !x.used && x.r.supplierGstin === g && Math.abs(x.r.taxable + taxTotal(heads(x.r)) - e.total) <= TOLERANCE)
    );
  };

  for (const e of purchases) {
    const books = heads(e);
    const base = { entryId: e.id, supplierName: e.partyName, supplierGstin: e.partyGstin, invoiceNo: e.invoiceNo, books, taxableBooks: e.taxable };
    const eligible = e.documentType === "tax_invoice" && !e.itcRisk;

    if (e.status === "needs_review") {
      const match = findRecord(e);
      if (match) match.used = true;
      rows.push({ ...base, status: "needs_review", portal: match ? heads(match.r) : null, taxablePortal: match?.r.taxable ?? null, claimable: zero(),
        message: "Held back until you review this bill. Its ITC is not claimed." });
      continue;
    }
    if (!eligible) {
      rows.push({ ...base, status: "itc_not_available", portal: null, taxablePortal: null, claimable: zero(), message: e.itcRisk ?? "Not eligible for input tax credit." });
      continue;
    }
    const match = findRecord(e);
    if (!match) {
      rows.push({ ...base, status: "missing_in_2b", portal: null, taxablePortal: null, claimable: zero(),
        message: "Supplier has not reported this invoice in GSTR-1, so it is not in your GSTR-2B. Ask them to file it; claim the ITC once it appears." });
      continue;
    }
    match.used = true;
    const portal = heads(match.r);
    if (!match.r.itcAvailable) {
      rows.push({ ...base, status: "itc_not_available", portal, taxablePortal: match.r.taxable, claimable: zero(), message: "GSTR-2B marks this invoice's ITC as not available." });
      continue;
    }
    const diffs = diffHeads(books, portal);
    const taxableDiff = Math.abs(e.taxable - match.r.taxable) > TOLERANCE;
    const numberDiffers = invoiceKey(e.invoiceNo) !== invoiceKey(match.r.invoiceNo);
    if (diffs.length || taxableDiff) {
      rows.push({ ...base, status: "value_mismatch", portal, taxablePortal: match.r.taxable, claimable: minHeads(books, portal),
        message: `Bill and GSTR-2B differ on ${[...(taxableDiff ? ["taxable value"] : []), ...diffs.map((d) => d.toUpperCase())].join(", ")}. Claiming only the lower amount; ask the supplier to amend.` });
      continue;
    }
    rows.push({ ...base, status: "matched", portal, taxablePortal: match.r.taxable, claimable: books,
      message: numberDiffers ? `Matched by supplier and amount; invoice number reads "${match.r.invoiceNo}" on the portal.` : "Bill matches GSTR-2B." });
  }

  for (const x of records.filter((x) => !x.used)) {
    rows.push({
      status: "missing_in_books", entryId: null, supplierName: x.r.supplierName, supplierGstin: x.r.supplierGstin, invoiceNo: x.r.invoiceNo,
      books: null, portal: heads(x.r), taxableBooks: null, taxablePortal: x.r.taxable, claimable: zero(),
      message: "A supplier reported this sale to you, but there is no bill in your books. Find the bill or check it isn't a wrong entry by the supplier.",
    });
  }

  const itcInBooks = round(purchases.filter((e) => e.documentType === "tax_invoice").reduce((s, e) => add(s, heads(e)), zero()));
  const itcClaimable = round(rows.reduce((s, r) => add(s, r.claimable), zero()));
  const counts = { matched: 0, value_mismatch: 0, missing_in_2b: 0, missing_in_books: 0, itc_not_available: 0, needs_review: 0 } as Record<ReconStatus, number>;
  for (const r of rows) counts[r.status]++;
  const docType = new Map(purchases.map((e) => [e.id, e.documentType]));
  let itcRecoverable = 0;
  let itcBlocked = 0;
  for (const r of rows) {
    if (!r.books) continue; // missing_in_books: nothing in the books, so nothing at risk
    if (r.status === "value_mismatch" || r.status === "missing_in_2b") itcRecoverable += taxTotal(r.books) - taxTotal(r.claimable);
    else if ((r.status === "needs_review" || r.status === "itc_not_available") && docType.get(r.entryId ?? "") === "tax_invoice") itcBlocked += taxTotal(r.books);
  }
  return {
    period, rows, itcInBooks, itcClaimable, itcAtRisk: r2(taxTotal(itcInBooks) - taxTotal(itcClaimable)),
    itcRecoverable: r2(itcRecoverable), itcBlocked: r2(itcBlocked), counts,
  };
}

export interface SetOffResult {
  liability: TaxHeads;
  credit: TaxHeads;
  paidByCredit: TaxHeads;
  cashPayable: TaxHeads;
  creditLeft: TaxHeads;
}

/**
 * Uses input tax credit against output tax as the CGST Act allows (s.49 and
 * rule 88A). IGST credit is used in full first: on IGST, and then the remainder
 * on CGST and SGST "in any order and in any proportion". We spend it where it
 * saves cash: first on the CGST/SGST that their own credit can't cover, then
 * any left on CGST, then SGST. Only then CGST credit (CGST, then IGST) and SGST
 * credit (SGST, then IGST). CGST credit can never pay SGST or the other way
 * round. Cess credit only pays cess.
 */
export function setOff(liability: TaxHeads, credit: TaxHeads): SetOffResult {
  const due = { ...liability };
  const left = { ...credit };
  const paid = zero();
  const spend = (from: keyof TaxHeads, to: keyof TaxHeads, cap = Infinity) => {
    const amt = Math.max(0, Math.min(left[from], due[to], cap));
    left[from] -= amt;
    due[to] -= amt;
    paid[to] += amt;
  };
  spend("igst", "igst");
  const needC = Math.max(0, due.cgst - left.cgst);
  const needS = Math.max(0, due.sgst - left.sgst);
  spend("igst", "cgst", needC); spend("igst", "sgst", needS);
  spend("igst", "cgst"); spend("igst", "sgst");
  spend("cgst", "cgst"); spend("cgst", "igst");
  spend("sgst", "sgst"); spend("sgst", "igst");
  spend("cess", "cess");
  return { liability: round(liability), credit: round(credit), paidByCredit: round(paid), cashPayable: round(due), creditLeft: round(left) };
}

export interface ReturnSummary {
  period: string;
  outwardTaxable: number;
  outputTax: TaxHeads;
  recon: ReconResult;
  setOff: SetOffResult;
  netCash: number;
  blockers: string[];
}

/** GSTR-3B style figures for a period: sales tax minus the ITC that is safe to claim. */
export function returnSummary(entries: LedgerEntry[], gstr2b: Gstr2b | null, period: string): ReturnSummary {
  const live = entries.filter(isLive);
  const sales = live.filter((e) => e.kind === "sale" && monthOf(e.invoiceDate) === period);
  const outputTax = round(sales.reduce((s, e) => add(s, heads(e)), zero()));
  const recon = reconcile(live, gstr2b, period);
  const so = setOff(outputTax, recon.itcClaimable);
  const blockers: string[] = [];
  const review = live.filter((e) => e.status === "needs_review" && monthOf(e.invoiceDate) === period);
  if (review.length) blockers.push(`${review.length} bill(s) for ${period} need your review first`);
  // A bill with no readable date belongs to no month, so it would silently drop out of every return.
  const undated = live.filter((e) => !isValidIsoDate(e.invoiceDate));
  if (undated.length) blockers.push(`${undated.length} bill(s) have no readable date; fix or leave them out before filing`);
  if (!gstr2b || gstr2b.period !== period) blockers.push(`GSTR-2B for ${period} is not loaded, so ITC can't be checked`);
  return {
    period,
    outwardTaxable: r2(sales.reduce((s, e) => s + e.taxable, 0)),
    outputTax,
    recon,
    setOff: so,
    netCash: taxTotal(so.cashPayable),
    blockers,
  };
}
