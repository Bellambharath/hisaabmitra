import { describe, expect, it } from "vitest";
import type { BillExtraction } from "./bill-schema";
import { runChecks } from "./checks";
import { gstinCheckChar } from "./gstin";
import { billDirection, dateReasons, entryFromBill, normalizeBusinessName } from "./ledger";
import type { Business } from "./types";

const gstin = (first14: string) => first14 + gstinCheckChar(first14);
const OWN = gstin("23AAQFA4821K1Z");
const SUPPLIER = gstin("23AAAAA1111A1Z");

const business: Business = {
  name: "Annapurna Foods", gstin: OWN, city: "Indore", state: "Madhya Pradesh", udyamCategory: "micro",
  sector: "Namkeen & masala manufacturing", activity: "manufacturing", sample: false,
};

function bill(o: Partial<BillExtraction> = {}): BillExtraction {
  return {
    document_type: "tax_invoice", handwritten: false, languages: ["English"],
    supplier: { name: "Shree Balaji Oil Mills", gstin: SUPPLIER, address: null, state: "Madhya Pradesh" },
    buyer: { name: "Annapurna Foods", gstin: OWN, address: null, state: "Madhya Pradesh" },
    invoice_number: "SBO/1", invoice_date: "2026-10-04",
    line_items: [{ description: "Refined soybean oil 15 L tin", hsn_sac: "1507", quantity: 2, unit: "tin", rate: 1800, amount: 3600, gst_rate: 5 }],
    taxable_value: 3600, cgst: 90, sgst: 90, igst: null, cess: null, other_charges: null, round_off: null, total: 3780,
    payment_mode: "credit", unreadable_fields: [], embedded_instructions: [], confidence: 0.95, ...o,
  };
}

const entry = (b: BillExtraction, today?: string) =>
  entryFromBill(b, runChecks(b), null, business, { id: "e1", source: "photo", createdAt: "2026-11-29T00:00:00Z", today });

describe("billDirection", () => {
  const noGstin = (supplier: string, buyer = "Someone Else") =>
    bill({ supplier: { name: supplier, gstin: null, address: null, state: null }, buyer: { name: buyer, gstin: null, address: null, state: null } });

  it("decides by GSTIN first", () => {
    expect(billDirection(bill(), business)).toBe("purchase");
    expect(billDirection(bill({ supplier: { name: "X", gstin: OWN, address: null, state: null }, buyer: { name: "Y", gstin: SUPPLIER, address: null, state: null } }), business)).toBe("sale");
  });
  it("does not treat a supplier that only shares the first word as a sale", () => {
    expect(billDirection(noGstin("Annapurna Flour Mill"), business)).toBe("purchase");
    expect(billDirection(noGstin("Shree Balaji Oil Mills"), { ...business, name: "Shree Ganesh Traders" })).toBe("purchase");
  });
  it("treats the business's own full name, written loosely, as a sale", () => {
    expect(billDirection(noGstin("M/s. ANNAPURNA FOODS PVT. LTD."), business)).toBe("sale");
    expect(billDirection(noGstin("Annapurna Foods"), business)).toBe("sale");
  });
  it("normalises business names", () => {
    expect(normalizeBusinessName("M/S Annapurna  Foods (Private Limited)")).toBe("annapurna foods");
    expect(normalizeBusinessName(null)).toBe("");
  });
});

describe("entryFromBill dates", () => {
  it("stores Indian day-first dates as ISO", () => {
    const e = entry(bill({ invoice_date: "30/11/2026" }));
    expect(e.invoiceDate).toBe("2026-11-30");
    expect(e.reviewReasons).toEqual([]);
    expect(e.status).toBe("ok");
  });
  it.each(["2026-13-05", "2026-11-31", null, "Oct 2026"])("holds %s for review as unreadable", (raw) => {
    const e = entry(bill({ invoice_date: raw }));
    expect(e.invoiceDate).toBeNull();
    expect(e.reviewReasons).toContain("Bill date could not be read");
    expect(e.status).toBe("needs_review");
  });
  it("flags a date more than a day in the future when today is known", () => {
    expect(entry(bill({ invoice_date: "2026-12-05" }), "2026-11-29").reviewReasons).toContain("Bill date looks wrong (in the future)");
    expect(entry(bill({ invoice_date: "2026-11-30" }), "2026-11-29").reviewReasons).toEqual([]); // one day ahead is fine
  });
  it("flags a date older than 18 months when today is known", () => {
    expect(entry(bill({ invoice_date: "2025-05-28" }), "2026-11-29").reviewReasons).toContain("Bill date looks wrong (older than 18 months)");
    expect(entry(bill({ invoice_date: "2025-05-29" }), "2026-11-29").reviewReasons).toEqual([]);
  });
  it("does not judge plausibility without today", () => {
    expect(entry(bill({ invoice_date: "2019-01-01" })).reviewReasons).toEqual([]);
    expect(dateReasons("2019-01-01", "not-a-date")).toEqual([]);
  });
});
