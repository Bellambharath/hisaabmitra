import { describe, expect, it } from "vitest";
import { msmeInterest, paymentLimit, paymentStatus } from "./payments";
import type { LedgerEntry } from "./types";

const entry = (o: Partial<LedgerEntry>): LedgerEntry => ({
  id: "e1", kind: "sale", source: "sample", documentType: "tax_invoice", partyName: "Buyer", partyGstin: null, invoiceNo: "1",
  invoiceDate: "2026-10-01", taxable: 10000, cgst: 250, sgst: 250, igst: 0, cess: 0, total: 10500, checks: [], itcRisk: null,
  injection: [], status: "ok", reviewReasons: [], acceptedOn: null, agreedCreditDays: null, counterpartyIsMSE: false, paidOn: null,
  createdAt: "2026-10-01T00:00:00Z", ...o,
});

describe("paymentLimit (MSMED Act s.15)", () => {
  it("is 15 days with no written agreement", () => expect(paymentLimit(null).days).toBe(15));
  it("follows a written agreement up to 45 days", () => expect(paymentLimit(30).days).toBe(30));
  it("caps longer agreements at 45 days", () => expect(paymentLimit(60).days).toBe(45));
});

describe("paymentStatus", () => {
  it("flags a sale with no agreement as overdue after 15 days", () => {
    const s = paymentStatus(entry({}), "2026-10-20");
    expect(s.dueDate).toBe("2026-10-16");
    expect(s.state).toBe("overdue");
    expect(s.overdueDays).toBe(4);
    expect(s.interest).toBeGreaterThan(0);
  });
  it("uses the acceptance date when given", () => {
    expect(paymentStatus(entry({ acceptedOn: "2026-10-10" }), "2026-10-20").state).toBe("due_soon");
  });
  it("caps a 60-day agreement at 45 days", () => {
    const s = paymentStatus(entry({ agreedCreditDays: 60 }), "2026-11-20");
    expect(s.dueDate).toBe("2026-11-15");
    expect(s.state).toBe("overdue");
  });
  it("ignores purchases from suppliers that are not micro/small", () => {
    expect(paymentStatus(entry({ kind: "purchase" }), "2026-12-31").covered).toBe(false);
    expect(paymentStatus(entry({ kind: "purchase", counterpartyIsMSE: true }), "2026-12-31").state).toBe("overdue");
  });
  it("reports late payment once paid", () => {
    const s = paymentStatus(entry({ paidOn: "2026-10-26" }), "2026-12-01");
    expect(s.state).toBe("paid");
    expect(s.overdueDays).toBe(10);
  });
});

describe("msmeInterest (s.16: monthly compounding at 3x bank rate)", () => {
  it("compounds monthly", () => {
    // 3 x 6% = 18% a year, 1.5% a month, 2 full months
    expect(msmeInterest(10000, 60, 6)).toBeCloseTo(10000 * (1.015 ** 2 - 1), 2);
  });
  it("is zero when not overdue", () => expect(msmeInterest(10000, 0)).toBe(0));
});
