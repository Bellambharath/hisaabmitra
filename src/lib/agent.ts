import { createHash, randomUUID } from "node:crypto";
import { isLive, ownerIsMse } from "./business";
import { fmtDate } from "./dates";
import { returnSummary, taxTotal, type ReturnSummary } from "./gst-recon";
import { sanitizeLabel } from "./injection";
import { paymentStatus } from "./payments";
import type { ActionStatus, ActionType, AgentAction, LedgerEntry, Workspace } from "./types";

// The agent plans; the owner decides. Planning is deterministic: it reads only
// numbers and statuses from the ledger, never free text from a bill, so text
// printed on a bill cannot create, approve or change an action. Every action
// starts as "pending" and runs only after the owner approves it; the approval
// is bound to a hash of the exact payload, and the database enforces the same
// rules with a trigger. Filing and CA-pack payloads are also re-checked against
// the current books when they run, so an approval cannot outlive the figures
// it was given for.

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object).sort().map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const hashPayload = (payload: unknown) => createHash("sha256").update(stableStringify(payload)).digest("hex");

/** The filing period the agent works on: the previous calendar month. */
export function filingPeriod(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

export function newAction(type: ActionType, title: string, payload: Record<string, unknown>, now: string): AgentAction {
  return { id: randomUUID(), type, title, payload, payloadHash: hashPayload(payload), status: "pending", proposedAt: now, decidedAt: null, executedAt: null, result: null };
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function gstr3bPayload(s: ReturnSummary) {
  return {
    key: `gstr3b:${s.period}`,
    period: s.period,
    table_3_1_a: { taxable_value: s.outwardTaxable, ...s.outputTax },
    table_4_a_5_itc_claimed: s.recon.itcClaimable,
    itc_held_back: s.recon.itcAtRisk,
    itc_to_recover: s.recon.itcRecoverable,
    itc_blocked: s.recon.itcBlocked,
    paid_through_itc: s.setOff.paidByCredit,
    tax_payable_in_cash: s.setOff.cashPayable,
    total_cash: s.netCash,
  };
}

// ---------- CA pack CSV ----------

export const CA_HEADER = ["kind", "party", "gstin", "invoice_no", "invoice_date", "taxable", "cgst", "sgst", "igst", "total", "status"];

/**
 * One CSV cell, quoted. Text that a spreadsheet would run as a formula
 * (starting with = + - @, tab or CR) gets a leading apostrophe, because party
 * names and invoice numbers come from untrusted bill photos.
 */
export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** The CA pack rows for a period (header first). Lists every bill of the month, including ones the owner left out (status "excluded"). */
export function caRows(entries: LedgerEntry[], period: string): string[][] {
  const rows = entries
    .filter((e) => e.invoiceDate?.startsWith(period))
    .map((e) => [e.kind, sanitizeLabel(e.partyName), e.partyGstin ?? "", sanitizeLabel(e.invoiceNo, 30), e.invoiceDate ?? "", e.taxable, e.cgst, e.sgst, e.igst, e.total, e.status].map(String));
  return [CA_HEADER, ...rows];
}

export const rowsToCsv = (rows: string[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n");

/**
 * The GSTR-3B and CA-pack payloads the current books support for a period, or
 * null while something blocks filing (a bill to review, no GSTR-2B, ...).
 * Only live entries count; bills the owner left out appear only in the CA rows.
 */
export function filingPayloads(ws: Workspace, period: string) {
  const summary = returnSummary(ws.entries.filter(isLive), ws.gstr2b, period);
  if (summary.blockers.length) return null;
  const gstr3b = gstr3bPayload(summary);
  const share = {
    key: `share:${period}`,
    period,
    gstr3b,
    mismatches: summary.recon.rows.filter((r) => r.status !== "matched").map((r) => ({ status: r.status, supplier: sanitizeLabel(r.supplierName), gstin: r.supplierGstin, invoice: sanitizeLabel(r.invoiceNo, 30), message: r.message })),
    rows: caRows(ws.entries, period),
  };
  return { summary, gstr3b, share };
}

// ---------- Payment reminders ----------

function reminderMessages(p: { buyer: string; invoiceNo: string; amount: number; dueDate: string | null; overdueDays: number; interest: number }, business: string) {
  const buyer = p.buyer ? `${p.buyer} ji` : "ji";
  const buyerHi = p.buyer ? `${p.buyer} जी` : "जी";
  const invoice = p.invoiceNo || "-";
  const due = fmtDate(p.dueDate);
  const message =
    `Namaste ${buyer}, invoice ${invoice} ka ${inr(p.amount)} ka bhugtan ${due} tak hona tha (${p.overdueDays} din der). ` +
    `Kripya jaldi bhugtan karein. MSMED Act 2006 ki dhara 15-16 ke anusaar der par byaaj lagta hai (abhi tak lagbhag ${inr(p.interest)}). ` +
    `— ${business}`;
  const messageHi =
    `नमस्ते ${buyerHi}, इनवॉइस ${invoice} का ${inr(p.amount)} का भुगतान ${due} तक होना था (${p.overdueDays} दिन की देरी)। ` +
    `कृपया जल्द भुगतान करें। MSMED Act 2006 की धारा 15–16 के अनुसार देर से भुगतान पर ब्याज लगता है (अब तक लगभग ${inr(p.interest)})। ` +
    `— ${business}`;
  return { message, messageHi };
}

// ---------- Planning ----------

const isFiling = (a: AgentAction) => a.type === "file_gstr3b" || a.type === "share_with_ca";

/**
 * Proposes the next actions. Never proposes filing while a bill needs review.
 * A filing or CA-pack proposal is skipped only when one with the same figures
 * (same payload hash) is already open; if the books changed, a new one is
 * proposed ("Revised: ..."). Reminders are proposed once per bill and stage.
 */
export function planActions(ws: Workspace, today: string, now = new Date().toISOString()): AgentAction[] {
  const open = ws.actions.filter((a) => a.status !== "rejected");
  const proposals: AgentAction[] = [];
  const period = filingPeriod(today);

  const proposeFiling = (type: ActionType, title: string, payload: { key: string } & Record<string, unknown>) => {
    const hash = hashPayload(payload);
    const sameKey = open.filter((a) => a.payload.key === payload.key);
    if (sameKey.some((a) => a.payloadHash === hash)) return;
    proposals.push(newAction(type, sameKey.length ? `Revised: ${title}` : title, payload, now));
  };

  const filing = filingPayloads(ws, period);
  if (filing) {
    const { summary, gstr3b, share } = filing;
    proposeFiling("file_gstr3b", `File GSTR-3B for ${period}: pay ${inr(summary.netCash)} in cash, claim ${inr(taxTotal(summary.recon.itcClaimable))} ITC`, gstr3b);
    proposeFiling("share_with_ca", `Share ${period} books and GST working with your CA`, share);
  }

  const openKeys = new Set(open.map((a) => String(a.payload.key)));
  const covered = ownerIsMse(ws.business);
  const business = sanitizeLabel(ws.business.name);
  for (const e of ws.entries.filter((x) => x.kind === "sale" && x.status === "ok" && isLive(x))) {
    const p = paymentStatus(e, today, covered);
    if (p.state !== "overdue") continue;
    // Any open reminder for this bill and stage counts, whatever its hash, so the
    // daily-growing interest does not spawn a new proposal every day.
    const key = `reminder:${e.id}:${p.overdueDays >= 30 ? "30" : "1"}`;
    if (openKeys.has(key)) continue;
    const facts = { buyer: sanitizeLabel(e.partyName), invoiceNo: sanitizeLabel(e.invoiceNo, 30), amount: e.total, dueDate: p.dueDate, overdueDays: p.overdueDays, interest: p.interest };
    proposals.push(newAction("send_payment_reminder", `Send payment reminder to ${facts.buyer || "buyer"} for ${inr(e.total)}`, {
      key,
      entryId: e.id,
      ...facts,
      ...reminderMessages(facts, business),
    }, now));
  }
  return proposals;
}

/**
 * Pending GSTR-3B / CA-pack proposals whose figures no longer match the books
 * (or that the books no longer support at all). The plan route rejects these
 * as superseded.
 */
export function staleActions(ws: Workspace, today: string): string[] {
  const fallback = filingPeriod(today);
  return ws.actions
    .filter((a) => a.status === "pending" && isFiling(a))
    .filter((a) => {
      const current = filingPayloads(ws, String(a.payload.period ?? fallback));
      const payload = current ? (a.type === "file_gstr3b" ? current.gstr3b : current.share) : null;
      return !payload || hashPayload(payload) !== a.payloadHash;
    })
    .map((a) => a.id);
}

export const SUPERSEDED_REASON = "Books changed after this was proposed";

const ALLOWED: Record<ActionStatus, ActionStatus[]> = { pending: ["approved", "rejected"], approved: ["executed"], rejected: [], executed: [] };

/** Same rule the database trigger enforces; also used by the in-memory store. */
export function assertTransition(from: ActionStatus, to: ActionStatus) {
  if (!ALLOWED[from].includes(to)) throw new Error(`action status cannot go from ${from} to ${to}`);
}

export class ApprovalError extends Error {}

const BOOKS_CHANGED = "Books changed since you approved; ask the agent again.";

/**
 * Runs an approved action. HisaabMitra prepares filings and messages; it never
 * submits to the GST portal or sends a message by itself. The owner downloads
 * the return figures or taps the WhatsApp link. Nothing here generates new
 * text or figures: it hands back exactly what was approved, after checking
 * that the books still support it.
 */
export function executeAction(action: AgentAction, ws: Workspace) {
  if (action.status !== "approved") throw new ApprovalError("This action has not been approved by the owner.");
  if (hashPayload(action.payload) !== action.payloadHash) throw new ApprovalError("This action changed after it was approved, so it will not run.");

  if (isFiling(action)) {
    const current = filingPayloads(ws, String(action.payload.period));
    const payload = current ? (action.type === "file_gstr3b" ? current.gstr3b : current.share) : null;
    if (!payload || hashPayload(payload) !== action.payloadHash) throw new ApprovalError(BOOKS_CHANGED);
  }

  switch (action.type) {
    case "file_gstr3b":
      return {
        kind: "gstr3b_ready",
        note: "Return figures are ready. Enter them on the GST portal (or send to your GST Suvidha Provider). HisaabMitra does not submit returns by itself.",
        figures: action.payload,
      };
    case "share_with_ca": {
      const rows = action.payload.rows;
      if (!Array.isArray(rows)) throw new ApprovalError(BOOKS_CHANGED);
      return { kind: "ca_pack", note: "Download this pack and send it to your CA yourself.", csv: rowsToCsv(rows as string[][]), working: action.payload };
    }
    case "send_payment_reminder": {
      const p = action.payload as { entryId?: string; message?: string; messageHi?: string };
      const entry = ws.entries.find((e) => e.id === p.entryId);
      if (!entry) throw new ApprovalError("This bill is no longer in your books, so the reminder will not be prepared.");
      if (!isLive(entry)) throw new ApprovalError("You left this bill out of your books, so the reminder will not be prepared.");
      if (entry.paidOn) throw new ApprovalError("This bill is already marked paid, so the reminder will not be prepared.");
      if (typeof p.message !== "string" || typeof p.messageHi !== "string") throw new ApprovalError("This reminder was proposed by an older version; ask the agent again.");
      const text = `${p.messageHi}\n\n${p.message}`;
      return { kind: "reminder_ready", note: "Tap the link to send it from your own WhatsApp. Nothing was sent automatically.", text, whatsappLink: `https://wa.me/?text=${encodeURIComponent(text)}` };
    }
  }
}
