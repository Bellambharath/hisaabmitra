import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_DATE, ownerIsMse } from "./business";
import { itcRisk, runChecks } from "./checks";
import { taxTotal } from "./gst-recon";
import { entryFromBill } from "./ledger";
import { parseGstr2b } from "./gstr2b";
import { benchBills, demoBills, demoGstr2b, gstr2bPortalJson, missingBill, SAMPLE_BUSINESS, sampleBillById } from "./sample-data";
import { MemoryStore } from "./store";
import type { Workspace } from "./types";
import { analyze, seedWorkspace } from "./workspace";

// The demo persona after the F1 rename (Annapurna Foods, a micro namkeen and
// masala maker). These are the figures the golden test deliberately leaves out.

const PERIOD = "2026-10";
let ws: Workspace;
let store: MemoryStore;
let id: string;

beforeAll(async () => {
  store = new MemoryStore();
  id = randomUUID();
  await seedWorkspace(store, id); // default date
  ws = (await store.getWorkspace(id))!;
});

describe("demo persona", () => {
  it("is Annapurna Foods, a micro manufacturer covered by the MSMED payment rule", () => {
    expect(SAMPLE_BUSINESS.name).toBe("Annapurna Foods");
    expect(SAMPLE_BUSINESS.activity).toBe("manufacturing");
    expect(SAMPLE_BUSINESS.udyamCategory).toBe("micro");
    expect(SAMPLE_BUSINESS.sector).toBe("Namkeen & masala manufacturing");
    expect(ownerIsMse(SAMPLE_BUSINESS)).toBe(true);
    expect(ws.business).toEqual(SAMPLE_BUSINESS);
  });

  it("seeds at DEMO_DATE by default", () => {
    const a = analyze(ws, DEMO_DATE);
    expect(analyze(ws).today).toBe(DEMO_DATE); // sample workspace is pinned
    expect(a.period).toBe(PERIOD);
    const fromDemoDate = demoBills(DEMO_DATE, PERIOD).map((b) => [b.bill.invoice_number, b.bill.invoice_date]);
    expect(ws.entries.map((e) => [e.invoiceNo, e.invoiceDate])).toEqual(fromDemoDate);
  });

  it("has outward taxable ₹3,34,690", () => {
    expect(analyze(ws).gst.outwardTaxable).toBe(334690);
  });

  it("re-maps s2 to masala and sev at 5%: taxable 1,59,540, total 1,67,517, IGST 7,977", () => {
    const s2 = ws.entries.find((e) => e.kind === "sale" && e.partyName === "Orange City Retail")!;
    expect([s2.taxable, s2.total, s2.igst]).toEqual([159540, 167517, 7977]);
  });

  it("numbers every sale AF/ and prints the new name and address on them", () => {
    const sales = ws.entries.filter((e) => e.kind === "sale");
    expect(sales).toHaveLength(5);
    for (const e of sales) expect(e.invoiceNo).toMatch(/^AF\//);
    for (const b of demoBills(DEMO_DATE, PERIOD)) {
      const own = b.id.startsWith("demo-s") ? b.bill.supplier : b.bill.buyer;
      expect(own.name).toBe("Annapurna Foods");
      expect(own.address).toBe("Palda Industrial Area, Indore");
    }
  });

  it("keeps the old name on the frozen bench bills", () => {
    // Every 4th bench bill is a sale (the owner is the supplier); the rest are purchases.
    const owners = benchBills().map((b) => (Number(b.id.slice(-2)) % 4 === 0 ? b.bill.supplier : b.bill.buyer));
    for (const o of owners) {
      expect(o.name).toBe("Annapurna Traders");
      expect(o.address).toBe("Siyaganj Main Road, Indore");
      expect(o.gstin).toBe(SAMPLE_BUSINESS.gstin);
    }
  });
});

describe("demo-x1: the bill missing from the books", () => {
  it("is Indore Masala Udyog IMU/7765, Hindi + English, and is never seeded", () => {
    const x1 = missingBill(PERIOD);
    expect(sampleBillById("demo-x1", DEMO_DATE, PERIOD)).toEqual(x1);
    expect(x1.style).toBe("hindi");
    expect(x1.bill.languages).toEqual(["Hindi", "English"]);
    expect(x1.bill.supplier.name).toBe("Indore Masala Udyog");
    expect(x1.bill.invoice_number).toBe("IMU/7765");
    expect(x1.bill.line_items[0].description).toMatch(/लाल मिर्च/);
    expect(demoBills(DEMO_DATE, PERIOD).map((b) => b.id)).not.toContain("demo-x1");
    expect(ws.entries.some((e) => e.invoiceNo === "IMU/7765")).toBe(false);
  });

  it("when added, matches GSTR-2B: ITC +₹765, cash ₹11,789, nothing missing in books", async () => {
    const before = analyze(ws).gst;
    const x1 = missingBill(PERIOD).bill;
    const entry = entryFromBill(x1, runChecks(x1), itcRisk(x1), SAMPLE_BUSINESS, { id: randomUUID(), source: "photo", createdAt: DEMO_DATE });
    expect(entry.kind).toBe("purchase");
    expect(entry.status).toBe("ok");
    const s2 = new MemoryStore();
    const id2 = randomUUID();
    await seedWorkspace(s2, id2);
    await s2.addEntries(id2, [entry]);
    const after = analyze((await s2.getWorkspace(id2))!).gst;
    expect(taxTotal(after.recon.itcClaimable) - taxTotal(before.recon.itcClaimable)).toBe(765);
    expect(after.netCash).toBe(11789);
    expect(after.recon.counts.missing_in_books).toBe(0);
    expect(after.recon.counts.matched).toBe(3);
  });
});

describe("sample GSTR-2B download (public/samples/gstr2b-2026-10.json)", () => {
  // Regenerate with: WRITE_SAMPLES=1 npx vitest run src/lib/persona.test.ts
  const file = fileURLToPath(new URL("../../public/samples/gstr2b-2026-10.json", import.meta.url));
  const expected = gstr2bPortalJson(demoGstr2b(demoBills(DEMO_DATE, PERIOD), PERIOD));
  if (process.env.WRITE_SAMPLES === "1") writeFileSync(file, `${JSON.stringify(expected, null, 2)}\n`);

  it("is in the portal B2B shape and matches the demo GSTR-2B", () => {
    const json = JSON.parse(readFileSync(file, "utf8"));
    expect(json).toEqual(expected);
    expect(json.data.rtnprd).toBe("102026");
    expect(json.data.docdata.b2b[0].inv[0].dt).toBe("04-10-2026");
  });

  it("parses back to exactly the seeded GSTR-2B", () => {
    const json = JSON.parse(readFileSync(file, "utf8"));
    expect(parseGstr2b(json)).toEqual(demoGstr2b(demoBills(DEMO_DATE, PERIOD), PERIOD));
    expect(parseGstr2b(json)).toEqual(ws.gstr2b);
  });
});
