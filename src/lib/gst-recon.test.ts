import { describe, expect, it } from "vitest";
import { invoiceKey, reconcile, returnSummary, setOff, taxTotal } from "./gst-recon";
import { parseGstr2b } from "./gstr2b";
import { seedWorkspace } from "./workspace";
import { MemoryStore } from "./store";
import { randomUUID } from "node:crypto";

const TODAY = "2026-11-29";
const PERIOD = "2026-10";

async function demo() {
  const store = new MemoryStore();
  const id = randomUUID();
  await seedWorkspace(store, id, TODAY);
  return (await store.getWorkspace(id))!;
}

describe("invoiceKey", () => {
  it("treats separators, case and leading zeros as the same invoice", () => {
    expect(invoiceKey("KAF/0098")).toBe(invoiceKey("kaf-98"));
    expect(invoiceKey("SBO/26-27/0412")).toBe(invoiceKey("SBO 26-27 412"));
    expect(invoiceKey("A-1")).not.toBe(invoiceKey("A-11"));
  });
});

describe("reconcile on the demo month", () => {
  it("classifies every demo bill the way the scenario intends", async () => {
    const ws = await demo();
    const r = reconcile(ws.entries, ws.gstr2b, PERIOD);
    const bySupplier = Object.fromEntries(r.rows.map((x) => [x.supplierName, x.status]));
    expect(bySupplier["Shree Balaji Oil Mills"]).toBe("matched");
    expect(bySupplier["Malwa Pulses & Grains"]).toBe("value_mismatch");
    expect(bySupplier["Narmada Packaging Industries"]).toBe("missing_in_2b");
    expect(bySupplier["Ramesh Kirana Supply"]).toBe("itc_not_available");
    expect(bySupplier["Quick Supplies Co"]).toBe("needs_review");
    expect(bySupplier["Kshipra Agro Foods"]).toBe("matched");
    expect(bySupplier["Indore Masala Udyog"]).toBe("missing_in_books");
  });

  it("claims only what both the bill and GSTR-2B support", async () => {
    const ws = await demo();
    const r = reconcile(ws.entries, ws.gstr2b, PERIOD);
    const mismatch = r.rows.find((x) => x.status === "value_mismatch")!;
    expect(taxTotal(mismatch.claimable)).toBe(taxTotal(mismatch.portal!));
    expect(taxTotal(mismatch.claimable)).toBeLessThan(taxTotal(mismatch.books!));
    expect(r.itcAtRisk).toBeCloseTo(taxTotal(r.itcInBooks) - taxTotal(r.itcClaimable), 2);
    expect(r.itcAtRisk).toBeGreaterThan(0);
  });

  it("blocks filing while a bill needs review", async () => {
    const ws = await demo();
    const s = returnSummary(ws.entries, ws.gstr2b, PERIOD);
    expect(s.blockers.join(" ")).toMatch(/need your review/);
  });
});

describe("setOff (CGST Act s.49, rule 88A)", () => {
  it("uses IGST credit first, across IGST, CGST, SGST", () => {
    const r = setOff({ igst: 100, cgst: 50, sgst: 50, cess: 0 }, { igst: 180, cgst: 0, sgst: 0, cess: 0 });
    expect(r.paidByCredit).toEqual({ igst: 100, cgst: 50, sgst: 30, cess: 0 });
    expect(r.cashPayable).toEqual({ igst: 0, cgst: 0, sgst: 20, cess: 0 });
  });
  it("never lets CGST credit pay SGST", () => {
    const r = setOff({ igst: 0, cgst: 10, sgst: 100, cess: 0 }, { igst: 0, cgst: 200, sgst: 0, cess: 0 });
    expect(r.cashPayable.sgst).toBe(100);
    expect(r.creditLeft.cgst).toBe(190);
  });
  it("lets CGST and SGST credit pay IGST after their own heads", () => {
    const r = setOff({ igst: 100, cgst: 20, sgst: 20, cess: 0 }, { igst: 0, cgst: 70, sgst: 40, cess: 0 });
    // ₹110 of credit against ₹140 of tax: ₹30 of IGST is left to pay in cash
    expect(r.paidByCredit).toEqual({ igst: 70, cgst: 20, sgst: 20, cess: 0 });
    expect(r.cashPayable).toEqual({ igst: 30, cgst: 0, sgst: 0, cess: 0 });
  });
});

describe("parseGstr2b", () => {
  it("reads the portal's B2B layout with item-level taxes", () => {
    const g = parseGstr2b({
      data: { rtnprd: "102026", docdata: { b2b: [{ ctin: "23aaamfk9043d1z5", trdnm: "X", inv: [{ inum: "K/1", dt: "05-10-2026", itcavl: "Y", items: [{ txval: 100, cgst: 2.5, sgst: 2.5 }, { txval: 50, cgst: 4.5, sgst: 4.5 }] }] }] } },
    });
    expect(g.period).toBe("2026-10");
    expect(g.records[0]).toMatchObject({ supplierGstin: "23AAAMFK9043D1Z5", invoiceDate: "2026-10-05", taxable: 150, cgst: 7, sgst: 7, itcAvailable: true });
  });
  it("rejects files without a B2B section", () => {
    expect(() => parseGstr2b({ data: {} })).toThrow(/GSTR-2B/);
  });
});
