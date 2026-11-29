import { createHash, randomUUID } from "node:crypto";
import { returnSummary, taxTotal, type ReturnSummary } from "./gst-recon";
import { sanitizeLabel } from "./injection";
import { paymentStatus } from "./payments";
import type { ActionStatus, ActionType, AgentAction, LedgerEntry, Workspace } from "./types";

// The agent plans; the owner decides. Planning is deterministic: it reads only
// numbers and statuses from the ledger, never free text from a bill, so text
// printed on a bill cannot create, approve or change an action. Every action
// starts as "pending" and runs only after the owner approves it; the approval
// is bound to a hash of the exact payload, and the database enforces the same
// rules with a trigger.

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
    paid_through_itc: s.setOff.paidByCredit,
    tax_payable_in_cash: s.setOff.cashPayable,
    total_cash: s.netCash,
  };
}

/** Proposes the next actions. Never proposes anything for a bill that needs review. */
export function planActions(ws: Workspace, today: string, now = new Date().toISOString()): AgentAction[] {
  const existingKeys = new Set(ws.actions.filter((a) => a.status !== "rejected").map((a) => String(a.payload.key)));
  const proposals: AgentAction[] = [];
  const period = filingPeriod(today);
  const summary = returnSummary(ws.entries, ws.gstr2b, period);

  if (summary.blockers.length === 0) {
    const payload = gstr3bPayload(summary);
    if (!existingKeys.has(payload.key)) {
      proposals.push(newAction("file_gstr3b", `File GSTR-3B for ${period}: pay ${inr(summary.netCash)} in cash, claim ${inr(taxTotal(summary.recon.itcClaimable))} ITC`, payload, now));
    }
    const shareKey = `share:${period}`;
    if (!existingKeys.has(shareKey)) {
      proposals.push(newAction("share_with_ca", `Share ${period} books and GST working with your CA`, { key: shareKey, period, gstr3b: payload, mismatches: summary.recon.rows.filter((r) => r.status !== "matched").map((r) => ({ status: r.status, supplier: sanitizeLabel(r.supplierName), gstin: r.supplierGstin, invoice: sanitizeLabel(r.invoiceNo, 30), message: r.message })) }, now));
    }
  }

  for (const e of ws.entries.filter((x) => x.kind === "sale" && x.status === "ok")) {
    const p = paymentStatus(e, today);
    if (p.state !== "overdue") continue;
    const key = `reminder:${e.id}:${p.overdueDays >= 30 ? "30" : "1"}`;
    if (existingKeys.has(key)) continue;
    proposals.push(newAction("send_payment_reminder", `Send payment reminder to ${sanitizeLabel(e.partyName) || "buyer"} for ${inr(e.total)}`, {
      key,
      entryId: e.id,
      buyer: sanitizeLabel(e.partyName),
      invoiceNo: sanitizeLabel(e.invoiceNo, 30),
      amount: e.total,
      dueDate: p.dueDate,
      overdueDays: p.overdueDays,
      interest: p.interest,
    }, now));
  }
  return proposals;
}

const ALLOWED: Record<ActionStatus, ActionStatus[]> = { pending: ["approved", "rejected"], approved: ["executed"], rejected: [], executed: [] };

/** Same rule the database trigger enforces; also used by the in-memory store. */
export function assertTransition(from: ActionStatus, to: ActionStatus) {
  if (!ALLOWED[from].includes(to)) throw new Error(`action status cannot go from ${from} to ${to}`);
}

export class ApprovalError extends Error {}

/**
 * Runs an approved action. HisaabMitra prepares filings and messages; it never
 * submits to the GST portal or sends a message by itself. The owner downloads
 * the return figures or taps the WhatsApp link.
 */
export function executeAction(action: AgentAction, ws: Workspace) {
  if (action.status !== "approved") throw new ApprovalError("This action has not been approved by the owner.");
  if (hashPayload(action.payload) !== action.payloadHash) throw new ApprovalError("This action changed after it was approved, so it will not run.");

  switch (action.type) {
    case "file_gstr3b":
      return {
        kind: "gstr3b_ready",
        note: "Return figures are ready. Enter them on the GST portal (or send to your GST Suvidha Provider). HisaabMitra does not submit returns by itself.",
        figures: action.payload,
      };
    case "share_with_ca": {
      const entries: LedgerEntry[] = ws.entries.filter((e) => e.invoiceDate?.startsWith(String(action.payload.period)));
      const header = "kind,party,gstin,invoice_no,invoice_date,taxable,cgst,sgst,igst,total,status";
      const csv = [header, ...entries.map((e) => [e.kind, sanitizeLabel(e.partyName), e.partyGstin ?? "", sanitizeLabel(e.invoiceNo, 30), e.invoiceDate ?? "", e.taxable, e.cgst, e.sgst, e.igst, e.total, e.status].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");
      return { kind: "ca_pack", note: "Download this pack and send it to your CA yourself.", csv, working: action.payload };
    }
    case "send_payment_reminder": {
      const p = action.payload as { buyer: string; invoiceNo: string; amount: number; dueDate: string; overdueDays: number; interest: number };
      const text =
        `Namaste ${p.buyer} ji, invoice ${p.invoiceNo} ka ${inr(p.amount)} ka bhugtan ${p.dueDate} tak hona tha (${p.overdueDays} din der). ` +
        `Kripya jaldi bhugtan karein. MSMED Act 2006 ki dhara 15-16 ke anusaar der par byaaj lagta hai (abhi tak lagbhag ${inr(p.interest)}). ` +
        `— ${sanitizeLabel(ws.business.name)}`;
      return { kind: "reminder_ready", note: "Tap the link to send it from your own WhatsApp. Nothing was sent automatically.", text, whatsappLink: `https://wa.me/?text=${encodeURIComponent(text)}` };
    }
  }
}
