import { describe, expect, it } from "vitest";
import { duplicateSummary, findDuplicate, sameBill } from "./dedupe";
import type { LedgerEntry } from "./types";

const base: LedgerEntry = {
  id: "a", kind: "purchase", source: "sample", documentType: "tax_invoice", partyName: "Quick Supplies Co", partyGstin: "23AAKFQ7755E1ZX",
  invoiceNo: "QS-0091", invoiceDate: "2026-10-20", taxable: 38400, cgst: 3456, sgst: 3456, igst: 0, cess: 0, total: 45312,
  checks: [], itcRisk: null, injection: [], status: "needs_review", reviewReasons: [], acceptedOn: null, agreedCreditDays: null,
  counterpartyIsMSE: false, paidOn: null, createdAt: "2026-11-29T00:00:00Z",
};
const bill = (over: Partial<LedgerEntry>): LedgerEntry => ({ ...base, id: "b", source: "photo", status: "ok", ...over });

describe("duplicate bills", () => {
  it("matches the same supplier GSTIN and invoice number, however it is written", () => {
    expect(sameBill(bill({ invoiceNo: "qs/91", partyGstin: "23aakfq7755e1zx", total: 1 }), base)).toBe(true);
  });

  it("matches a misread invoice number by date and total (within ₹1)", () => {
    expect(sameBill(bill({ invoiceNo: "QS-0097", total: 45312.8 }), base)).toBe(true);
    expect(sameBill(bill({ invoiceNo: "QS-0097", total: 45320 }), base)).toBe(false);
    expect(sameBill(bill({ invoiceNo: "QS-0097", invoiceDate: "2026-10-21" }), base)).toBe(false);
    expect(sameBill(bill({ invoiceNo: "QS-0097", invoiceDate: null }), { ...base, invoiceDate: null })).toBe(false);
  });

  it("never matches a different kind", () => {
    expect(sameBill(bill({ kind: "sale" }), base)).toBe(false);
  });

  it("never matches a different supplier, even with the same number", () => {
    expect(sameBill(bill({ partyGstin: "23ABKFS7310M1ZY" }), base)).toBe(false);
    expect(sameBill(bill({ partyGstin: null }), base)).toBe(false);
  });

  it("without GSTINs, matches on name, invoice number and date", () => {
    const memo = { ...base, partyGstin: null, partyName: "Ramesh Kirana Supply", invoiceNo: "57", invoiceDate: "2026-10-17", total: 4100 };
    expect(sameBill(bill({ ...memo, partyName: "  ramesh  KIRANA supply " }), memo)).toBe(true);
    expect(sameBill(bill({ ...memo, invoiceNo: "58" }), memo)).toBe(false);
    expect(sameBill(bill({ ...memo, invoiceDate: "2026-10-18" }), memo)).toBe(false);
    expect(sameBill(bill({ ...memo, partyName: "Ramesh Traders" }), memo)).toBe(false);
    expect(sameBill(bill({ ...memo, partyName: null }), { ...memo, partyName: null })).toBe(false);
    // no invoice number on either: the totals must agree too
    const noNo = { ...memo, invoiceNo: null };
    expect(sameBill(bill({ ...noNo }), noNo)).toBe(true);
    expect(sameBill(bill({ ...noNo, total: 5000 }), noNo)).toBe(false);
  });

  it("counts excluded and sample entries as already in the books", () => {
    const excluded = { ...base, status: "excluded" as const };
    const dup = findDuplicate(bill({}), [bill({ id: "c", partyGstin: "27AAKFV3381H1ZQ" }), excluded])!;
    expect(dup.id).toBe("a");
    expect(duplicateSummary(dup)).toEqual({ id: "a", partyName: "Quick Supplies Co", invoiceNo: "QS-0091", invoiceDate: "2026-10-20", source: "sample", status: "excluded" });
  });

  it("does not match an entry with itself", () => {
    expect(findDuplicate(base, [base])).toBeUndefined();
  });
});
