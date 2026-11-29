import { describe, expect, it } from "vitest";
import { invoiceKey, reconcile, returnSummary, setOff, taxTotal } from "./gst-recon";
import { parseGstr2b } from "./gstr2b";
import { seedWorkspace } from "./workspace";
import { MemoryStore } from "./store";
import type { LedgerEntry, Workspace } from "./types";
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
  it("spends leftover IGST credit where own credit falls short, so no cash is due (reviewer case)", () => {
    // One Gujarat purchase (IGST credit) plus local purchases; local sales only.
    const r = setOff({ igst: 0, cgst: 100, sgst: 100, cess: 0 }, { igst: 100, cgst: 50, sgst: 50, cess: 0 });
    expect(r.cashPayable).toEqual({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
    expect(r.creditLeft).toEqual({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
    expect(r.paidByCredit).toEqual({ igst: 0, cgst: 100, sgst: 100, cess: 0 });
  });
  it("splits too little IGST credit by shortfall and uses all own credit", () => {
    // Shortfalls: CGST 100-80 = 20, SGST 100-20 = 80. IGST 60 covers CGST 20 and SGST 40.
    const r = setOff({ igst: 0, cgst: 100, sgst: 100, cess: 0 }, { igst: 60, cgst: 80, sgst: 20, cess: 0 });
    expect(r.cashPayable).toEqual({ igst: 0, cgst: 0, sgst: 40, cess: 0 });
    expect(taxTotal(r.cashPayable)).toBe(40);
    expect(r.creditLeft).toEqual({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
  });
  it("uses IGST credit in full before any CGST or SGST credit (rule 88A)", () => {
    // IGST credit is more than the shortfalls: the rest still goes before own credit, CGST first.
    const r = setOff({ igst: 10, cgst: 100, sgst: 100, cess: 0 }, { igst: 150, cgst: 90, sgst: 90, cess: 0 });
    expect(r.creditLeft.igst).toBe(0);
    expect(r.cashPayable).toEqual({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
    // 10 on IGST, 10 + 10 on the shortfalls, then the remaining 120 on CGST (90) and SGST (30)
    expect(r.creditLeft).toEqual({ igst: 0, cgst: 90, sgst: 30, cess: 0 });
  });
});

const find = (ws: Workspace, invoiceNo: string) => ws.entries.find((e) => e.invoiceNo === invoiceNo)!;
const exclude = (ws: Workspace, invoiceNo: string): LedgerEntry[] =>
  ws.entries.map((e) => (e.invoiceNo === invoiceNo ? { ...e, status: "excluded" as const } : e));

describe("bills left out of the books (excluded)", () => {
  it("drops an excluded purchase from the recon rows and ITC in books", async () => {
    const ws = await demo();
    const before = reconcile(ws.entries, ws.gstr2b, PERIOD);
    const p = find(ws, "NPI/2026/3318"); // Narmada, missing in 2B
    const r = reconcile(exclude(ws, "NPI/2026/3318"), ws.gstr2b, PERIOD);
    expect(r.rows.some((x) => x.entryId === p.id)).toBe(false);
    expect(r.rows).toHaveLength(before.rows.length - 1);
    expect(r.itcInBooks.igst).toBe(before.itcInBooks.igst - 3726);
    expect(r.itcRecoverable).toBe(107.5);
  });

  it("turns an excluded bill's GSTR-2B record into a missing-in-books row", async () => {
    const ws = await demo();
    const p = find(ws, "SBO/26-27/0412"); // Balaji, matched
    const r = reconcile(exclude(ws, "SBO/26-27/0412"), ws.gstr2b, PERIOD);
    expect(r.rows.some((x) => x.entryId === p.id)).toBe(false);
    expect(r.rows.filter((x) => x.status === "missing_in_books").map((x) => x.supplierName)).toContain("Shree Balaji Oil Mills");
    expect(taxTotal(r.itcClaimable)).toBe(4180.5 - 1152);
  });

  it("drops an excluded sale from output tax", async () => {
    const ws = await demo();
    const s = ws.entries.find((e) => e.kind === "sale" && e.partyName === "Orange City Retail")!;
    const sum = returnSummary(ws.entries.map((e) => (e.id === s.id ? { ...e, status: "excluded" as const } : e)), ws.gstr2b, PERIOD);
    expect(sum.outputTax.igst).toBe(0);
    expect(taxTotal(sum.outputTax)).toBe(16734.5 - 7977);
  });

  it("excluding the tricky bill clears the blocker and keeps ₹12,554 cash", async () => {
    const ws = await demo();
    const s = returnSummary(exclude(ws, "QS-0091"), ws.gstr2b, PERIOD);
    expect(s.blockers).toEqual([]);
    expect(s.recon.itcAtRisk).toBe(3833.5);
    expect(s.recon.itcRecoverable).toBe(3833.5);
    expect(s.recon.itcBlocked).toBe(0);
    expect(taxTotal(s.recon.itcClaimable)).toBe(4180.5);
    expect(s.netCash).toBe(12554);
    expect(s.recon.rows).toHaveLength(6);
  });
});

describe("returnSummary with unreadable dates", () => {
  it("blocks filing while a live bill has no valid date, and ignores excluded ones", async () => {
    const ws = await demo();
    const p = find(ws, "KAF-98");
    const undated = ws.entries.map((e) => (e.id === p.id ? { ...e, invoiceDate: null } : e));
    const s = returnSummary(undated, ws.gstr2b, PERIOD);
    expect(s.blockers.some((b) => /1 bill\(s\) have no readable date/.test(b))).toBe(true);
    const left = returnSummary(undated.map((e) => (e.id === p.id ? { ...e, status: "excluded" as const } : e)), ws.gstr2b, PERIOD);
    expect(left.blockers.some((b) => /no readable date/.test(b))).toBe(false);
  });

  it("counts a stored date that is not a real calendar date as unreadable", async () => {
    const ws = await demo();
    const p = find(ws, "KAF-98");
    const s = returnSummary(ws.entries.map((e) => (e.id === p.id ? { ...e, invoiceDate: "2026-11-31" } : e)), ws.gstr2b, PERIOD);
    expect(s.blockers.some((b) => /no readable date/.test(b))).toBe(true);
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
