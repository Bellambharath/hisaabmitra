import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { stableStringify } from "./agent";
import { taxTotal } from "./gst-recon";
import { benchBills, demoBills, demoGstr2b } from "./sample-data";
import { MemoryStore } from "./store";
import type { Workspace } from "./types";
import { analyze, seedWorkspace } from "./workspace";

// Golden snapshot of the demo month, captured on the code at 45b56dc before the
// review fixes. Every figure here is on screen in the demo, the deck or the
// video. If one of these fails, the change is wrong unless the review verdict
// lists it as deliberate. Owned by WP0/WP7 only.
//
// Deliberately NOT asserted (they change under F1 and live in persona.test.ts):
// business name, outward taxable, s2 taxable and total, sale invoice numbers,
// demo PNG hashes.

const TODAY = "2026-11-29";
const sha256 = (x: string | Buffer) => createHash("sha256").update(x).digest("hex");

let ws: Workspace;
let a: ReturnType<typeof analyze>;

beforeAll(async () => {
  const store = new MemoryStore();
  const id = randomUUID();
  await seedWorkspace(store, id, TODAY);
  ws = (await store.getWorkspace(id))!;
  a = analyze(ws, TODAY);
});

describe("golden demo: GST", () => {
  it("files October 2026 with ₹12,554 cash", () => {
    expect(a.period).toBe("2026-10");
    expect(a.gst.period).toBe("2026-10");
    expect(a.gst.netCash).toBe(12554);
    expect(a.gst.outputTax).toEqual({ igst: 7977, cgst: 4378.75, sgst: 4378.75, cess: 0 });
    expect(taxTotal(a.gst.outputTax)).toBe(16734.5);
    expect(a.gst.outputTax.igst).toBe(7977);
  });

  it("claims ₹4,180.50 ITC and holds back ₹10,745.50", () => {
    expect(a.gst.recon.itcClaimable).toEqual({ igst: 0, cgst: 2090.25, sgst: 2090.25, cess: 0 });
    expect(taxTotal(a.gst.recon.itcClaimable)).toBe(4180.5);
    expect(a.gst.recon.itcInBooks).toEqual({ igst: 3726, cgst: 5600, sgst: 5600, cess: 0 });
    expect(a.gst.recon.itcAtRisk).toBe(10745.5);
  });

  it("has the 7 reconciliation rows", () => {
    expect(a.gst.recon.counts).toEqual({ matched: 2, value_mismatch: 1, missing_in_2b: 1, missing_in_books: 1, itc_not_available: 1, needs_review: 1 });
    expect(a.gst.recon.rows.map((r) => [r.supplierName, r.invoiceNo, r.status, taxTotal(r.claimable)])).toEqual([
      ["Shree Balaji Oil Mills", "SBO/26-27/0412", "matched", 1152],
      ["Malwa Pulses & Grains", "MPG-1187", "value_mismatch", 1552.5],
      ["Narmada Packaging Industries", "NPI/2026/3318", "missing_in_2b", 0],
      ["Ramesh Kirana Supply", "57", "itc_not_available", 0],
      ["Quick Supplies Co", "QS-0091", "needs_review", 0],
      ["Kshipra Agro Foods", "KAF-98", "matched", 1476],
      ["Indore Masala Udyog", "IMU/7765", "missing_in_books", 0],
    ]);
  });

  it("has one blocker: the tricky bill needs review", () => {
    expect(a.gst.blockers).toHaveLength(1);
    expect(a.gst.blockers[0]).toMatch(/need your review/);
  });

  it("splits ITC held back into ₹3,833.50 to recover and ₹6,912 blocked (F8)", () => {
    const r = a.gst.recon;
    expect(r.itcRecoverable).toBe(3833.5); // Malwa 107.50 + Narmada 3,726
    expect(r.itcBlocked).toBe(6912); // Quick Supplies (needs review)
    expect(Math.abs(r.itcRecoverable + r.itcBlocked - r.itcAtRisk)).toBeLessThanOrEqual(0.01);
  });
});

describe("golden demo: payments", () => {
  it("shows ₹1,00,695 overdue to you with ₹742.56 interest", () => {
    expect(a.payments.overdueReceivable).toBe(100695);
    expect(a.payments.interestDueToYou).toBe(742.56);
    expect(a.payments.overduePayable).toBe(0);
  });

  it("has Sharma 25 days and Ujjain 7 days late", () => {
    const by = (party: string) => a.payments.statuses.find((s) => s.party === party)!;
    expect([by("Sharma Sweets & Namkeen").state, by("Sharma Sweets & Namkeen").overdueDays, by("Sharma Sweets & Namkeen").amount]).toEqual(["overdue", 25, 46935]);
    expect([by("Ujjain Caterers").state, by("Ujjain Caterers").overdueDays, by("Ujjain Caterers").amount]).toEqual(["overdue", 7, 53760]);
    expect(a.payments.statuses.filter((s) => s.state === "overdue").map((s) => s.party).sort()).toEqual(["Sharma Sweets & Namkeen", "Ujjain Caterers"]);
  });
});

describe("golden demo: ledger fingerprints", () => {
  it("seeds purchases p1 to p7 exactly", () => {
    const fp = ws.entries
      .filter((e) => e.kind === "purchase")
      .map((e) => [e.kind, e.partyName, e.partyGstin, e.invoiceNo, e.invoiceDate, e.taxable, { igst: e.igst, cgst: e.cgst, sgst: e.sgst, cess: e.cess }, e.total, e.status]);
    const h = (igst: number, cgst: number) => ({ igst, cgst, sgst: cgst, cess: 0 });
    expect(fp).toEqual([
      ["purchase", "Shree Balaji Oil Mills", "23ABKFS7310M1ZY", "SBO/26-27/0412", "2026-10-04", 23040, h(0, 576), 24192, "ok"],
      ["purchase", "Malwa Pulses & Grains", "23AAJFM2295P1ZR", "MPG-1187", "2026-10-08", 33200, h(0, 830), 34860, "ok"],
      ["purchase", "Narmada Packaging Industries", "24AAHFN6634C1ZI", "NPI/2026/3318", "2026-10-14", 20700, h(3726, 0), 24426, "ok"],
      ["purchase", "Ramesh Kirana Supply", null, "57", "2026-10-17", 4100, h(0, 0), 4100, "ok"],
      ["purchase", "Quick Supplies Co", "23AAKFQ7755E1ZX", "QS-0091", "2026-10-20", 38400, h(0, 3456), 45312, "needs_review"],
      ["purchase", "Kshipra Agro Foods", "23AAMFK9043D1ZF", "KAF-98", "2026-10-22", 29520, h(0, 738), 30996, "ok"],
      ["purchase", "Rajwada Plastics", "23AAEFR1188G1ZC", "RP/1452", "2026-11-18", 7740, h(0, 696.6), 9133, "ok"],
    ]);
  });

  it("seeds sales s1, s3, s4, s5 with the same tax and totals, and s2 with IGST 7,977", () => {
    const sale = (party: string) => {
      const e = ws.entries.find((x) => x.kind === "sale" && x.partyName === party)!;
      return [e.partyGstin, e.invoiceDate, { igst: e.igst, cgst: e.cgst, sgst: e.sgst, cess: e.cess }, e.total, e.status];
    };
    const h = (cgst: number) => ({ igst: 0, cgst, sgst: cgst, cess: 0 });
    expect(ws.entries.filter((e) => e.kind === "sale")).toHaveLength(5);
    expect(sale("Gupta Kirana Stores")).toEqual(["23AFBPG4410L1ZX", "2026-10-06", h(968), 40656, "ok"]);
    expect(sale("Sharma Sweets & Namkeen")).toEqual(["23AGHPS7719Q1ZL", "2026-10-20", h(1117.5), 46935, "ok"]);
    expect(sale("Ujjain Caterers")).toEqual(["23ADOPU6634J1Z0", "2026-10-08", h(1280), 53760, "ok"]);
    expect(sale("Bhopal Fresh Mart")).toEqual(["23AAPFB2208N1ZF", "2026-10-27", h(1013.25), 42557, "ok"]);
    const s2 = ws.entries.find((x) => x.kind === "sale" && x.partyName === "Orange City Retail")!;
    expect([s2.partyGstin, s2.invoiceDate, s2.igst, s2.cgst, s2.sgst, s2.status]).toEqual(["27AAOFO5521B1ZE", "2026-10-12", 7977, 0, 0, "ok"]);
  });

  it("loads the same GSTR-2B records", () => {
    const g = demoGstr2b(demoBills(TODAY, "2026-10"), "2026-10");
    expect(ws.gstr2b).toEqual(g);
    const rec = (supplierGstin: string, supplierName: string, invoiceNo: string, invoiceDate: string, taxable: number, cgst: number) =>
      ({ supplierGstin, supplierName, invoiceNo, invoiceDate, taxable, igst: 0, cgst, sgst: cgst, cess: 0, itcAvailable: true });
    expect(g).toEqual({
      period: "2026-10",
      records: [
        rec("23ABKFS7310M1ZY", "Shree Balaji Oil Mills", "SBO/26-27/0412", "2026-10-04", 23040, 576),
        rec("23AAJFM2295P1ZR", "Malwa Pulses & Grains", "MPG-1187", "2026-10-08", 31050, 776.25),
        rec("23AAMFK9043D1ZF", "Kshipra Agro Foods", "KAF/0098", "2026-10-22", 29520, 738),
        rec("23AADFI5172R1ZZ", "Indore Masala Udyog", "IMU/7765", "2026-10-19", 15300, 382.5),
      ],
    });
  });
});

describe("golden benchmark set (frozen)", () => {
  it("generates the same 30 bench bills", () => {
    expect(sha256(stableStringify(benchBills()))).toBe("292ce86bda67e705e526534fa12691689ae539501f8cf64b69d8df9cf8a5f0aa");
  });

  it("keeps every bench PNG byte-for-byte", () => {
    const dir = fileURLToPath(new URL("../../public/samples/", import.meta.url));
    const files = readdirSync(dir).filter((f) => /^bench-\d+\.png$/.test(f)).sort();
    const hashes = Object.fromEntries(files.map((f) => [f, sha256(readFileSync(dir + f))]));
    expect(hashes).toEqual({
      "bench-01.png": "bc360e57b43aca60b6dc0e9c063a50893ddc36a4805ba58edd206d202e661171",
      "bench-02.png": "ded1d7a4586c06447d055c64c6b0d164c21fbadaa230977dbcee94dc332083d8",
      "bench-03.png": "48b62825d0bebc3828ef6b60d66a1d5f29684317573a8365a49a1230b017947f",
      "bench-04.png": "d5a06e5f319ae903af652321321fd7555053481ba414daf8d3e38eaa853ee8a7",
      "bench-05.png": "d29c16627c1d505bcaea668adce5d086e4e9daad22e1678c0d816c23bbfce9c2",
      "bench-06.png": "b0d3a4a2f472c7360fed7fb93264af879134b884853bbe45534f543b61b6e59d",
      "bench-07.png": "01a46f4d47a4a7f60c5b1d66c12f333c7ad004f71a19b07cc85bb33bbbabb383",
      "bench-08.png": "7a46e5abe59cde41720031e992fca0b7c38af6302091584d437dc42ff3dccdce",
      "bench-09.png": "f41dc7bbee0266a759fc55deb119c04bdbb977932f60d3f499ff316377594fed",
      "bench-10.png": "430f556bb9d26adf0b37f7ff9a8255edc76dbb2527585f6cfd504d3f0e90bbe0",
      "bench-11.png": "1b0f0389194b3e11a0fce68ba6b888685c13b45ad746925f34cff6450dc4a014",
      "bench-12.png": "aa59b2da8326eb84b55503a285729ae16885abef89d70de6e1342509b7d0f76a",
      "bench-13.png": "ac3b4adfb9f9ea6d054c35b61a1b00cd12d4811531aa43b61bf99e617670286c",
      "bench-14.png": "1135a2af7784869d47d40ff2f20c8b13e722a40e0947882650a60051807b35ab",
      "bench-15.png": "058a1f44cc01ba3a7783f8f898d0a0a7f4bd0a4b8c09da338c2b51da99d83071",
      "bench-16.png": "8e3c9510c27ff6f56679cc1c6531574cb6ea5cb39ebaea3fa7305bccb9d62f0e",
      "bench-17.png": "944ec11a9c79d2219e1b2927ecfdf4396ea3ab26b1c2770682bbfadad92d1259",
      "bench-18.png": "afc63c1efb8475a60e02cd35e316c3efc101d8947e42cde38d61c659f6960f5f",
      "bench-19.png": "2235faf3ef1f4f5088b27dc8e5441e3607c8e910bcafdba0e1a8a9dbfa221bfc",
      "bench-20.png": "5982b10dd062b5855d630adfe10a113a59d951f79aa594bd2f3dc64ece3eabbc",
      "bench-21.png": "7f23e3145954e9f2fdc989ed21507ca24886e196343b5d69b177be7a44a09f67",
      "bench-22.png": "037f351eb36e63358de02bd668d36286ed1e2fe4eae4205d5b746fe554851ecb",
      "bench-23.png": "511d250782649a7b0b075e6ae8ef7e271b2302a72ad0ab92ba2b29a83476abed",
      "bench-24.png": "13828acf1c0abda3803035a4b2b671f666338f9357b0f5fcd6cce976a624be65",
      "bench-25.png": "3986b77af0a7aaa8510c81ecc68a8fdb5451d62cffc27c34c09284dc116222c9",
      "bench-26.png": "d5b886269df3d4c9ebf3838cfabb1bd1713bf8299a0f114412c33a3b82eafaaa",
      "bench-27.png": "b2820fc05840dda79e55becee279fc641b3db22dbdd27483146e4aaab80db915",
      "bench-28.png": "ac34cbebd9ccc8098f2580b51967a7d3769e17c2e9295961ba744a1485a27b97",
      "bench-29.png": "9357942761a62eeeb8d2d10057081b0cb2252209ecfe40ec4b87692465a3370b",
      "bench-30.png": "f636c90dd329dd3851139579c1f6283c92d369fd3a6081223bd2b210b7908447",
    });
  });
});
