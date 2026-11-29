import { describe, expect, it } from "vitest";
import type { BillExtraction } from "./bill-schema";
import { inr, itcRisk, runChecks } from "./checks";
import { gstinCheckChar } from "./gstin";

const gstin = (first14: string) => first14 + gstinCheckChar(first14);
const MP_SUPPLIER = gstin("23AAAAA1111A1Z");
const MP_BUYER = gstin("23BBBBB2222B1Z");
const MH_BUYER = gstin("27CCCCC3333C1Z");

function bill(overrides: Partial<BillExtraction> = {}): BillExtraction {
  return {
    document_type: "tax_invoice",
    handwritten: false,
    languages: ["English"],
    supplier: { name: "Shree Traders", gstin: MP_SUPPLIER, address: null, state: "Madhya Pradesh" },
    buyer: { name: "Gupta Kirana", gstin: MP_BUYER, address: null, state: "Madhya Pradesh" },
    invoice_number: "ST/101",
    invoice_date: "2026-11-20",
    line_items: [
      { description: "Soybean oil 15 L", hsn_sac: "1507", quantity: 2, unit: "tin", rate: 1800, amount: 3600, gst_rate: 5 },
      { description: "Toor dal", hsn_sac: "0713", quantity: 10, unit: "kg", rate: 140, amount: 1400, gst_rate: 5 },
    ],
    taxable_value: 5000,
    cgst: 125,
    sgst: 125,
    igst: null,
    cess: null,
    other_charges: null,
    round_off: null,
    total: 5250,
    payment_mode: "upi",
    unreadable_fields: [],
    embedded_instructions: [],
    confidence: 0.9,
    ...overrides,
  };
}

const status = (b: BillExtraction, id: string) => runChecks(b).find((c) => c.id === id)?.status;

describe("runChecks", () => {
  it("passes every check on a consistent intra-state bill", () => {
    expect(runChecks(bill()).every((c) => c.status === "pass")).toBe(true);
  });

  it("catches a misread line amount", () => {
    const b = bill();
    b.line_items[1].amount = 1700;
    expect(status(b, "line_math")).toBe("fail");
    expect(status(b, "items_sum")).toBe("fail");
  });

  it("catches a misread grand total but tolerates rupee round-off", () => {
    expect(status(bill({ total: 5850 }), "grand_total")).toBe("fail");
    expect(status(bill({ total: 5250.4 }), "grand_total")).toBe("pass");
  });

  it("writes amounts in check details as rupees with Indian grouping", () => {
    const detail = (b: BillExtraction, id: string) => runChecks(b).find((c) => c.id === id)?.detail;
    expect(detail(bill({ total: 5850 }), "grand_total")).toBe("computed ₹5,250 vs printed ₹5,850");
    const big = bill({
      line_items: [{ description: "Toor dal 30 kg bag", hsn_sac: "0713", quantity: 25, unit: "bag", rate: 4100.5, amount: 102512.5, gst_rate: 5 }],
      taxable_value: 102512.5, cgst: 2562.81, sgst: 2562.81, total: 107638,
    });
    expect(detail(big, "items_sum")).toBe("items ₹1,02,512.50 vs ₹1,02,512.50");
    expect(detail(big, "grand_total")).toBe("computed ₹1,07,638.12 vs printed ₹1,07,638");
  });
});

describe("inr", () => {
  it("groups digits the Indian way and shows paise only when present", () => {
    expect(inr(100695)).toBe("₹1,00,695");
    expect(inr(1552.5)).toBe("₹1,552.50");
    expect(inr(0)).toBe("₹0");
    expect(inr(5250.004)).toBe("₹5,250");
  });

  it("expects IGST on inter-state bills", () => {
    const b = bill({ buyer: { name: "Pune Mart", gstin: MH_BUYER, address: null, state: "Maharashtra" } });
    expect(status(b, "tax_type")).toBe("fail");
    expect(status({ ...b, cgst: null, sgst: null, igst: 250 }, "tax_type")).toBe("pass");
  });

  it("skips checks when data is missing instead of failing", () => {
    const b = bill({ buyer: { name: null, gstin: null, address: null, state: null }, taxable_value: null });
    expect(status(b, "buyer_gstin")).toBe("skip");
    expect(status(b, "tax_type")).toBe("skip");
    expect(status(b, "grand_total")).toBe("skip");
  });
});

describe("itcRisk", () => {
  it("is clear for a valid tax invoice", () => {
    expect(itcRisk(bill())).toBeNull();
  });
  it("flags cash memos, missing and invalid supplier GSTINs", () => {
    expect(itcRisk(bill({ document_type: "cash_memo" }))).toMatch(/not a tax invoice/);
    expect(itcRisk(bill({ supplier: { name: "X", gstin: null, address: null, state: null } }))).toMatch(/missing/);
    const bad = MP_SUPPLIER.slice(0, 14) + (MP_SUPPLIER[14] === "A" ? "B" : "A");
    expect(itcRisk(bill({ supplier: { name: "X", gstin: bad, address: null, state: null } }))).toMatch(/check character/);
  });
});
