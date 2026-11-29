import type { BillExtraction } from "./bill-schema";
import { validateGstin } from "./gstin";

// Deterministic checks that catch misreads the model can't see.
// Each check returns pass/fail/skip so the UI and the benchmark can count them.

export type CheckStatus = "pass" | "fail" | "skip";
export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  detail?: string;
}

const close = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
// Indian bills round to the rupee; allow ₹1 or 0.5%, whichever is larger.
const tol = (n: number) => Math.max(1, Math.abs(n) * 0.005);
const sum = (xs: (number | null)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);
/** "₹1,00,695" or "₹1,552.50": rupees with Indian digit grouping, paise only when there are any. */
export const inr = (x: number) => {
  const r = Math.round(x * 100) / 100;
  const paise = Number.isInteger(r) ? 0 : 2;
  return `₹${r.toLocaleString("en-IN", { minimumFractionDigits: paise, maximumFractionDigits: 2 })}`;
};

export function runChecks(bill: BillExtraction): Check[] {
  const checks: Check[] = [];

  for (const [role, party] of [["supplier", bill.supplier], ["buyer", bill.buyer]] as const) {
    if (!party.gstin) {
      checks.push({ id: `${role}_gstin`, label: `${role} GSTIN valid`, status: "skip", detail: "not on bill" });
      continue;
    }
    const g = validateGstin(party.gstin);
    checks.push({
      id: `${role}_gstin`,
      label: `${role} GSTIN valid`,
      status: g.valid ? "pass" : "fail",
      detail: g.valid ? `${g.gstin} · ${g.state}` : `${g.gstin} ${g.reason}`,
    });
  }

  // Each line: quantity × rate ≈ amount
  const lineMath = bill.line_items.filter((l) => l.quantity != null && l.rate != null && l.amount != null);
  if (lineMath.length === 0) {
    checks.push({ id: "line_math", label: "Line items: qty × rate = amount", status: "skip" });
  } else {
    const bad = lineMath.filter((l) => !close(l.quantity! * l.rate!, l.amount!, tol(l.amount!)));
    checks.push({
      id: "line_math",
      label: "Line items: qty × rate = amount",
      status: bad.length ? "fail" : "pass",
      detail: bad.length ? `mismatch on: ${bad.map((l) => l.description).join(", ")}` : `${lineMath.length} lines ok`,
    });
  }

  // Sum of line amounts ≈ taxable value (or total, on bills without tax)
  const lineTotal = sum(bill.line_items.map((l) => l.amount));
  const hasTax = [bill.cgst, bill.sgst, bill.igst].some((t) => (t ?? 0) > 0);
  const target = bill.taxable_value ?? (hasTax ? null : bill.total);
  if (bill.line_items.length === 0 || target == null) {
    checks.push({ id: "items_sum", label: "Line items add up", status: "skip" });
  } else {
    checks.push({
      id: "items_sum",
      label: "Line items add up",
      status: close(lineTotal, target, tol(target)) ? "pass" : "fail",
      detail: `items ${inr(lineTotal)} vs ${inr(target)}`,
    });
  }

  // Taxable + taxes + charges + round-off ≈ total
  if (bill.total == null || bill.taxable_value == null) {
    checks.push({ id: "grand_total", label: "Taxes add up to the total", status: "skip" });
  } else {
    const computed = sum([bill.taxable_value, bill.cgst, bill.sgst, bill.igst, bill.cess, bill.other_charges, bill.round_off]);
    checks.push({
      id: "grand_total",
      label: "Taxes add up to the total",
      status: close(computed, bill.total, tol(bill.total)) ? "pass" : "fail",
      detail: `computed ${inr(computed)} vs printed ${inr(bill.total)}`,
    });
  }

  // Intra-state supply → CGST = SGST and no IGST; inter-state → IGST only
  const s = bill.supplier.gstin ? validateGstin(bill.supplier.gstin) : null;
  const b = bill.buyer.gstin ? validateGstin(bill.buyer.gstin) : null;
  if (!hasTax || !s?.valid || !b?.valid) {
    checks.push({ id: "tax_type", label: "Right tax type (CGST+SGST vs IGST)", status: "skip" });
  } else {
    const intra = s.stateCode === b.stateCode;
    const ok = intra
      ? (bill.igst ?? 0) === 0 && close(bill.cgst ?? 0, bill.sgst ?? 0, 1)
      : (bill.cgst ?? 0) === 0 && (bill.sgst ?? 0) === 0 && (bill.igst ?? 0) > 0;
    checks.push({
      id: "tax_type",
      label: "Right tax type (CGST+SGST vs IGST)",
      status: ok ? "pass" : "fail",
      detail: intra ? "same state: expects CGST + SGST" : "different states: expects IGST",
    });
  }

  return checks;
}

/**
 * Input tax credit is at risk when a purchase bill lacks a valid supplier GSTIN
 * or is not a tax invoice.
 */
export function itcRisk(bill: BillExtraction): string | null {
  if (bill.document_type !== "tax_invoice") return "not a tax invoice, so no input tax credit";
  if (!bill.supplier.gstin) return "supplier GSTIN missing, so ITC can't be claimed";
  const g = validateGstin(bill.supplier.gstin);
  if (!g.valid) return `supplier GSTIN ${g.reason}; ask the supplier for a corrected bill`;
  return null;
}
