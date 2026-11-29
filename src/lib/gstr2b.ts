import type { Gstr2b, Gstr2bRecord } from "./types";
import { normalizeGstin } from "./gstin";

// GSTR-2B is the auto-drafted input-tax-credit statement the GST portal builds
// from what suppliers filed. Owners download it as JSON. This parser reads the
// B2B section of that download (ctin / inv / inum / dt / itcavl, with taxes at
// invoice level or per item) and also a simple { period, records } format.

const num = (x: unknown) => (typeof x === "number" ? x : Number(x ?? 0)) || 0;
const r2 = (x: number) => Math.round(x * 100) / 100;

function isoFromIndian(dt: string): string {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(dt.trim());
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return dt.trim().slice(0, 10);
}

function periodFromReturn(rtnprd: string): string {
  const m = /^(\d{2})(\d{4})$/.exec(rtnprd.trim());
  return m ? `${m[2]}-${m[1]}` : rtnprd;
}

type Raw = Record<string, unknown>;

export function parseGstr2b(input: unknown): Gstr2b {
  const root = input as Raw;
  if (root && Array.isArray(root.records) && typeof root.period === "string") {
    return { period: root.period, records: (root.records as Raw[]).map(simpleRecord) };
  }
  const data = (root?.data ?? root) as Raw;
  const docdata = (data?.docdata ?? {}) as Raw;
  const b2b = docdata.b2b;
  if (!Array.isArray(b2b)) {
    throw new Error("This doesn't look like a GSTR-2B file: no B2B invoice section found.");
  }
  const records: Gstr2bRecord[] = [];
  for (const supplier of b2b as Raw[]) {
    const gstin = normalizeGstin(String(supplier.ctin ?? ""));
    for (const inv of (supplier.inv as Raw[] | undefined) ?? []) {
      const items = (inv.items as Raw[] | undefined) ?? [];
      const sumItems = (k: string) => items.reduce((s, it) => s + num(it[k]), 0);
      const pick = (k: string) => (inv[k] != null ? num(inv[k]) : sumItems(k));
      records.push({
        supplierGstin: gstin,
        supplierName: (supplier.trdnm as string) ?? null,
        invoiceNo: String(inv.inum ?? ""),
        invoiceDate: isoFromIndian(String(inv.dt ?? "")),
        taxable: r2(pick("txval")),
        igst: r2(pick("igst")),
        cgst: r2(pick("cgst")),
        sgst: r2(pick("sgst")),
        cess: r2(pick("cess")),
        itcAvailable: String(inv.itcavl ?? "Y").toUpperCase() !== "N",
      });
    }
  }
  const period = data.rtnprd ? periodFromReturn(String(data.rtnprd)) : (records[0]?.invoiceDate.slice(0, 7) ?? "");
  return { period, records };
}

function simpleRecord(r: Raw): Gstr2bRecord {
  return {
    supplierGstin: normalizeGstin(String(r.supplierGstin ?? "")),
    supplierName: (r.supplierName as string) ?? null,
    invoiceNo: String(r.invoiceNo ?? ""),
    invoiceDate: String(r.invoiceDate ?? ""),
    taxable: r2(num(r.taxable)),
    igst: r2(num(r.igst)),
    cgst: r2(num(r.cgst)),
    sgst: r2(num(r.sgst)),
    cess: r2(num(r.cess)),
    itcAvailable: r.itcAvailable !== false,
  };
}
