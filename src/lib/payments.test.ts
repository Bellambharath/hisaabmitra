import { describe, expect, it } from "vitest";
import { BANK_RATE_PERCENT, msmeInterest, parseBankRate, paymentBook, paymentLimit, paymentStatus } from "./payments";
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

describe("paymentStatus with bad dates (never throws)", () => {
  it("is not covered, with a plain reason, when the start date is not a real date", () => {
    for (const invoiceDate of ["2026-13-05", "2026-11-31", "30/11/2026", null]) {
      const s = paymentStatus(entry({ invoiceDate }), "2026-11-29");
      expect(s.state).toBe("not_covered");
      expect(s.message).toBe("No valid date to start the clock from.");
    }
    expect(paymentStatus(entry({ acceptedOn: "2026-02-30" }), "2026-11-29").state).toBe("not_covered");
  });
  it("does not throw on a misread paid date", () => {
    const s = paymentStatus(entry({ paidOn: "2026-10-45" }), "2026-11-29");
    expect(s.state).toBe("paid");
    expect(s.overdueDays).toBe(0);
  });
  it("paymentBook survives a ledger with garbled dates", () => {
    const entries = [entry({ id: "a", invoiceDate: "2026-13-05" }), entry({ id: "b", invoiceDate: null }), entry({ id: "c" })];
    const book = paymentBook(entries, "2026-11-29");
    expect(book.statuses.map((s) => s.entryId)).toEqual(["c"]);
    expect(book.overdueReceivable).toBe(10500);
  });
});

describe("paymentBook coverage", () => {
  it("drops sales when the owner is not covered (e.g. a trader)", () => {
    const entries = [entry({ id: "s" }), entry({ id: "p", kind: "purchase", counterpartyIsMSE: true })];
    expect(paymentBook(entries, "2026-11-29", false).statuses.map((s) => s.entryId)).toEqual(["p"]);
    expect(paymentBook(entries, "2026-11-29", false).overdueReceivable).toBe(0);
    expect(paymentBook(entries, "2026-11-29", true).statuses.map((s) => s.kind).sort()).toEqual(["purchase", "sale"]);
  });
  it("ignores bills the owner left out of the books", () => {
    const book = paymentBook([entry({ id: "s", status: "excluded" }), entry({ id: "t" })], "2026-11-29");
    expect(book.statuses.map((s) => s.entryId)).toEqual(["t"]);
    expect(book.overdueReceivable).toBe(10500);
  });
});

describe("payment messages", () => {
  it("points an overdue sale to the MSME ODR portal", () => {
    expect(paymentStatus(entry({}), "2026-11-29").message).toMatch(/file a case on the MSME ODR portal \(odr\.msme\.gov\.in\)\.$/);
  });
  it("explains that only Udyam-registered micro/small manufacturers or service providers are covered", () => {
    expect(paymentStatus(entry({ kind: "purchase" }), "2026-11-29").message).toBe(
      "Supplier not marked as a Udyam-registered micro/small manufacturer or service provider, so the 45-day rule doesn't apply.",
    );
  });
});

describe("parseBankRate", () => {
  it("falls back to 5.75 when the setting is missing or not a positive number", () => {
    expect(parseBankRate(undefined)).toBe(5.75);
    expect(parseBankRate("abc")).toBe(5.75);
    expect(parseBankRate("")).toBe(5.75);
    expect(parseBankRate("-1")).toBe(5.75);
    expect(parseBankRate("Infinity")).toBe(5.75);
    expect(parseBankRate("6.25")).toBe(6.25);
  });
  it("keeps the module's rate a finite number", () => expect(Number.isFinite(BANK_RATE_PERCENT)).toBe(true));
});

describe("msmeInterest (s.16: monthly compounding at 3x bank rate)", () => {
  it("compounds monthly", () => {
    // 3 x 6% = 18% a year, 1.5% a month, 2 full months
    expect(msmeInterest(10000, 60, 6)).toBeCloseTo(10000 * (1.015 ** 2 - 1), 2);
  });
  it("is zero when not overdue", () => expect(msmeInterest(10000, 0)).toBe(0));
});
