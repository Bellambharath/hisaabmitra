import { randomUUID } from "node:crypto";
import { filingPeriod } from "./agent";
import { DEMO_DATE, ownerIsMse, workspaceToday } from "./business";
import { itcRisk, runChecks } from "./checks";
import { returnSummary } from "./gst-recon";
import { entryFromBill } from "./ledger";
import { paymentBook } from "./payments";
import { demoBills, demoGstr2b, SAMPLE_BUSINESS, shiftDays } from "./sample-data";
import type { Store } from "./store";
import type { LedgerEntry, Workspace } from "./types";

/** Kept for older imports; the clock lives in business.ts. */
export { todayIST } from "./business";

/** Seeds the sample business. Its books are dated relative to the pinned demo date by default. */
export async function seedWorkspace(store: Store, id: string, today = DEMO_DATE) {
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

export function analyze(ws: Workspace, today = workspaceToday(ws)) {
  const period = filingPeriod(today);
  return {
    today,
    period,
    gst: returnSummary(ws.entries, ws.gstr2b, period),
    payments: paymentBook(ws.entries, today, ownerIsMse(ws.business)),
  };
}

export type Analysis = ReturnType<typeof analyze>;
