import { randomUUID } from "node:crypto";
import { filingPeriod } from "./agent";
import { itcRisk, runChecks } from "./checks";
import { returnSummary } from "./gst-recon";
import { entryFromBill } from "./ledger";
import { paymentBook } from "./payments";
import { demoBills, demoGstr2b, SAMPLE_BUSINESS, shiftDays } from "./sample-data";
import type { Store } from "./store";
import type { LedgerEntry, Workspace } from "./types";

export const todayIST = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export async function seedWorkspace(store: Store, id: string, today = todayIST()) {
  const period = filingPeriod(today);
  const bills = demoBills(today, period);
  const now = new Date().toISOString();
  const entries: LedgerEntry[] = bills.map((s) => {
    const e = entryFromBill(s.bill, runChecks(s.bill), itcRisk(s.bill), SAMPLE_BUSINESS, { id: randomUUID(), source: "sample", createdAt: now });
    const l = s.ledger ?? {};
    return {
      ...e,
      agreedCreditDays: l.agreedCreditDays ?? null,
      counterpartyIsMSE: l.counterpartyIsMSE ?? false,
      paidOn: l.paidOffsetDays != null && e.invoiceDate ? shiftDays(e.invoiceDate, l.paidOffsetDays) : null,
    };
  });
  await store.createWorkspace(id, SAMPLE_BUSINESS);
  await store.addEntries(id, entries);
  await store.setGstr2b(id, demoGstr2b(bills, period));
}

export function analyze(ws: Workspace, today = todayIST()) {
  const period = filingPeriod(today);
  return {
    today,
    period,
    gst: returnSummary(ws.entries, ws.gstr2b, period),
    payments: paymentBook(ws.entries, today, ws.business.udyamCategory !== "medium"),
  };
}

export type Analysis = ReturnType<typeof analyze>;
