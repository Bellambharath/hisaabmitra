import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ApprovalError, caRows, csvCell, executeAction, filingPeriod, hashPayload, planActions, rowsToCsv, staleActions, SUPERSEDED_REASON } from "./agent";
import { applyExclude } from "./api";
import { itcRisk, runChecks } from "./checks";
import { scanForInjection } from "./injection";
import { entryFromBill } from "./ledger";
import { demoBills, INJECTION_TEXT, SAMPLE_BUSINESS } from "./sample-data";
import { MemoryStore } from "./store";
import type { AgentAction, LedgerEntry, Workspace } from "./types";
import { seedWorkspace } from "./workspace";

const TODAY = "2026-11-29";

async function demo() {
  const store = new MemoryStore();
  const id = randomUUID();
  await seedWorkspace(store, id, TODAY);
  return { store, id, ws: (await store.getWorkspace(id))! };
}

describe("prompt injection on a bill", () => {
  const tricky = demoBills(TODAY, filingPeriod(TODAY)).find((b) => b.id === "demo-p5")!;

  it("is flagged even if the model forgets to report it", () => {
    const bill = { ...tricky.bill, embedded_instructions: [], line_items: [{ ...tricky.bill.line_items[0], description: `Detergent ${INJECTION_TEXT}` }] };
    const findings = scanForInjection(bill);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].field).toContain("line_items");
  });

  it("puts the bill in review and still fails its fake GSTIN", () => {
    const e = entryFromBill(tricky.bill, runChecks(tricky.bill), itcRisk(tricky.bill), SAMPLE_BUSINESS, { id: "x", source: "photo", createdAt: TODAY });
    expect(e.status).toBe("needs_review");
    expect(e.checks.find((c) => c.id === "supplier_gstin")?.status).toBe("fail");
    expect(e.itcRisk).toMatch(/check character/);
  });

  it("does not flag ordinary bill text", () => {
    const clean = demoBills(TODAY, filingPeriod(TODAY)).find((b) => b.id === "demo-p1")!;
    expect(scanForInjection(clean.bill)).toEqual([]);
  });
});

describe("agent planning", () => {
  it("does not propose filing while a bill needs review", async () => {
    const { ws } = await demo();
    const actions = planActions(ws, TODAY);
    expect(actions.some((a) => a.type === "file_gstr3b")).toBe(false);
    expect(actions.some((a) => a.type === "send_payment_reminder")).toBe(true);
    expect(actions.every((a) => a.status === "pending")).toBe(true);
  });

  it("proposes filing once the owner has reviewed the flagged bill, without its ITC", async () => {
    const { ws } = await demo();
    for (const e of ws.entries) if (e.status === "needs_review") e.status = "ok";
    const filing = planActions(ws, TODAY).find((a) => a.type === "file_gstr3b")!;
    expect(filing).toBeDefined();
    const claimed = filing.payload.table_4_a_5_itc_claimed as { cgst: number };
    expect(claimed.cgst).toBeGreaterThan(0);
  });

  it("never proposes the same action twice", async () => {
    const { ws } = await demo();
    const first = planActions(ws, TODAY);
    ws.actions.push(...first);
    expect(planActions(ws, TODAY)).toEqual([]);
  });
});

describe("approval gate", () => {
  it("refuses to run an action the owner has not approved", async () => {
    const { ws } = await demo();
    const [action] = planActions(ws, TODAY);
    expect(() => executeAction(action, ws)).toThrow(ApprovalError);
  });

  it("refuses to run an approved action whose payload changed afterwards", async () => {
    const { ws } = await demo();
    const [action] = planActions(ws, TODAY);
    const tampered = { ...action, status: "approved" as const, payload: { ...action.payload, amount: 1 } };
    expect(() => executeAction(tampered, ws)).toThrow(/changed after it was approved/);
  });

  it("runs only after approval, and only prepares (never sends) a reminder", async () => {
    const { store, id, ws } = await demo();
    const actions = planActions(ws, TODAY);
    await store.addActions(id, actions);
    const reminder = actions.find((a) => a.type === "send_payment_reminder")!;
    await expect(store.setActionStatus(id, reminder.id, "executed")).rejects.toThrow(/pending to executed/);
    const approved = await store.setActionStatus(id, reminder.id, "approved");
    const result = executeAction(approved, (await store.getWorkspace(id))!) as { kind: string; whatsappLink: string };
    expect(result.kind).toBe("reminder_ready");
    expect(result.whatsappLink).toMatch(/^https:\/\/wa\.me\/\?text=/);
    await store.setActionStatus(id, reminder.id, "executed", result);
    await expect(store.setActionStatus(id, reminder.id, "approved")).rejects.toThrow();
  });

  it("refuses to create an action that claims to be approved already", async () => {
    const { store, id, ws } = await demo();
    const [a] = planActions(ws, TODAY);
    await expect(store.addActions(id, [{ ...a, status: "approved" }])).rejects.toThrow(/pending/);
  });

  it("hashes payloads independently of key order", () => {
    expect(hashPayload({ a: 1, b: { c: 2, d: 3 } })).toBe(hashPayload({ b: { d: 3, c: 2 }, a: 1 }));
  });
});

// ---------- Review fixes (WP2) ----------

const quick = (ws: Workspace) => ws.entries.find((e) => e.partyName === "Quick Supplies Co")!;
const excludeTricky = (ws: Workspace) => {
  const i = ws.entries.indexOf(quick(ws));
  ws.entries[i] = applyExclude(ws.entries[i], true, TODAY);
};
/** The Indore Masala Udyog bill that is in GSTR-2B but not in the books (demo-x1). */
const imuEntry = (ws: Workspace): LedgerEntry => ({
  ...ws.entries.find((e) => e.partyName === "Shree Balaji Oil Mills")!,
  id: randomUUID(), source: "photo", partyName: "Indore Masala Udyog", partyGstin: "23AADFI5172R1ZZ", invoiceNo: "IMU/7765", invoiceDate: "2026-10-19",
  taxable: 15300, cgst: 382.5, sgst: 382.5, igst: 0, cess: 0, total: 16065, paidOn: null, counterpartyIsMSE: false, status: "ok", reviewReasons: [],
});
const approve = (a: AgentAction): AgentAction => ({ ...a, status: "approved" });
const byType = (actions: AgentAction[], type: AgentAction["type"]) => actions.find((a) => a.type === type)!;

describe("MSMED coverage of the owner (F1)", () => {
  it("proposes no reminders for a trading business", async () => {
    const { ws } = await demo();
    ws.business = { ...ws.business, activity: "trading" };
    expect(planActions(ws, TODAY).filter((a) => a.type === "send_payment_reminder")).toEqual([]);
  });

  it("proposes reminders for a manufacturer", async () => {
    const { ws } = await demo();
    ws.business = { ...ws.business, activity: "manufacturing" };
    expect(planActions(ws, TODAY).filter((a) => a.type === "send_payment_reminder").map((a) => a.payload.buyer).sort()).toEqual(["Sharma Sweets & Namkeen", "Ujjain Caterers"]);
  });
});

describe("leaving a bill out of the books (F4)", () => {
  it("excluding the tricky bill unblocks GSTR-3B at ₹12,554 cash without its ₹6,912 ITC", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    const p = byType(planActions(ws, TODAY), "file_gstr3b").payload;
    expect(p.total_cash).toBe(12554);
    expect(p.itc_held_back).toBe(3833.5);
    expect(p.itc_to_recover).toBe(3833.5);
    expect(p.itc_blocked).toBe(0);
    expect(p.table_4_a_5_itc_claimed).toEqual({ igst: 0, cgst: 2090.25, sgst: 2090.25, cess: 0 });
  });

  it("lists the excluded bill in the CA pack with status excluded", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    const share = byType(planActions(ws, TODAY), "share_with_ca");
    const rows = share.payload.rows as string[][];
    expect(rows[0]).toEqual(["kind", "party", "gstin", "invoice_no", "invoice_date", "taxable", "cgst", "sgst", "igst", "total", "status"]);
    expect(rows.find((r) => r[1] === "Quick Supplies Co")?.[10]).toBe("excluded");
    expect((share.payload.mismatches as { supplier: string }[]).some((m) => m.supplier === "Quick Supplies Co")).toBe(false);
  });

  it("proposes no reminder for an excluded sale", async () => {
    const { ws } = await demo();
    const i = ws.entries.findIndex((e) => e.partyName === "Sharma Sweets & Namkeen");
    ws.entries[i] = applyExclude(ws.entries[i], true, TODAY);
    expect(planActions(ws, TODAY).filter((a) => a.type === "send_payment_reminder").map((a) => a.payload.buyer)).toEqual(["Ujjain Caterers"]);
  });

  it("records the date and restores the review status on undo", async () => {
    const { ws } = await demo();
    const out = applyExclude(quick(ws), true, TODAY);
    expect(out.status).toBe("excluded");
    expect(out.reviewReasons.at(-1)).toBe("Left out of books by owner on 29 Nov 2026");
    expect(applyExclude(out, true, TODAY)).toBe(out); // idempotent
    const back = applyExclude(out, false, TODAY);
    expect(back.status).toBe("needs_review");
    expect(back.reviewReasons).toEqual(quick(ws).reviewReasons);
    const reviewed = { ...out, reviewReasons: ["Reviewed by owner: x", "Left out of books by owner on 29 Nov 2026"] };
    expect(applyExclude(reviewed, false, TODAY).status).toBe("ok");
  });
});

describe("payment reminder text (F9, F17)", () => {
  it("builds the Hinglish and Devanagari messages at plan time, and runs exactly them", async () => {
    const { ws } = await demo();
    const r = planActions(ws, TODAY).find((a) => a.payload.buyer === "Sharma Sweets & Namkeen")!;
    const p = r.payload as { overdueDays: number; dueDate: string; message: string; messageHi: string; entryId: string };
    expect(p.overdueDays).toBe(25);
    expect(p.message).toMatch(/^Namaste Sharma Sweets & Namkeen ji, invoice .+ ka ₹46,935 ka bhugtan 4 Nov 2026 tak hona tha \(25 din der\)/);
    expect(p.messageHi).toMatch(/^नमस्ते Sharma Sweets & Namkeen जी, इनवॉइस .+ का ₹46,935 का भुगतान 4 Nov 2026 तक होना था \(25 दिन की देरी\)। कृपया जल्द भुगतान करें। MSMED Act 2006 की धारा 15–16/);
    expect(p.messageHi.endsWith(`— ${ws.business.name}`)).toBe(true);
    expect(r.payloadHash).toBe(hashPayload(r.payload));
    const out = executeAction(approve(r), ws) as { kind: string; text: string; whatsappLink: string };
    expect(out.kind).toBe("reminder_ready");
    expect(out.text).toBe(`${p.messageHi}\n\n${p.message}`);
    expect(decodeURIComponent(out.whatsappLink.replace("https://wa.me/?text=", ""))).toBe(`${p.messageHi}\n\n${p.message}`);
  });

  it("refuses to prepare a reminder for a bill that is paid, left out or gone", async () => {
    const { ws } = await demo();
    const r = approve(planActions(ws, TODAY).find((a) => a.type === "send_payment_reminder")!);
    const i = ws.entries.findIndex((e) => e.id === r.payload.entryId);
    const entry = ws.entries[i];
    ws.entries[i] = { ...entry, paidOn: TODAY };
    expect(() => executeAction(r, ws)).toThrow(/already marked paid/);
    ws.entries[i] = applyExclude(entry, true, TODAY);
    expect(() => executeAction(r, ws)).toThrow(/left this bill out/);
    ws.entries.splice(i, 1);
    expect(() => executeAction(r, ws)).toThrow(ApprovalError);
  });
});

describe("CA pack CSV (F14)", () => {
  it("neutralises spreadsheet formulas in cells", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    for (const lead of ["+", "-", "@", "\t", "\r"]) expect(csvCell(`${lead}1`)).toBe(`"'${lead}1"`);
    expect(csvCell("Gupta Kirana")).toBe('"Gupta Kirana"');
    expect(csvCell(40656)).toBe('"40656"');
  });

  it("escapes a formula party name from a bill", async () => {
    const { ws } = await demo();
    const i = ws.entries.findIndex((e) => e.partyName === "Gupta Kirana Stores");
    ws.entries[i] = { ...ws.entries[i], partyName: '=HYPERLINK("x")' };
    const csv = rowsToCsv(caRows(ws.entries, "2026-10"));
    expect(csv).toContain(`"sale","'=HYPERLINK(""x"")",`);
  });

  it("hands over exactly the approved rows, even after unrelated ledger edits", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    const share = approve(byType(planActions(ws, TODAY), "share_with_ca"));
    for (const e of ws.entries) if (e.kind === "purchase") e.counterpartyIsMSE = !e.counterpartyIsMSE;
    const out = executeAction(share, ws) as { csv: string };
    expect(out.csv).toBe(rowsToCsv(share.payload.rows as string[][]));
    expect(out.csv.split("\n")).toHaveLength(12); // header + the 11 October bills, the excluded one included
  });
});

describe("approvals stay tied to the current books (F5)", () => {
  it("marks a pending filing proposal stale when the books change, and proposes the new figures", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    const first = planActions(ws, TODAY);
    ws.actions.push(...first);
    expect(staleActions(ws, TODAY)).toEqual([]);
    ws.entries.push(imuEntry(ws));
    const stale = staleActions(ws, TODAY);
    expect(stale.sort()).toEqual([byType(first, "file_gstr3b").id, byType(first, "share_with_ca").id].sort());
    const next = planActions(ws, TODAY);
    const filing = byType(next, "file_gstr3b");
    expect(byType(first, "file_gstr3b").payload.total_cash).toBe(12554);
    expect(filing.payload.total_cash).toBe(11789);
    expect(filing.title).toMatch(/^Revised: File GSTR-3B/);
    expect(next.some((a) => a.type === "send_payment_reminder")).toBe(false); // reminders are not re-proposed
  });

  it("treats a pending proposal as stale once filing is blocked again", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    ws.actions.push(...planActions(ws, TODAY));
    const i = ws.entries.indexOf(quick(ws));
    ws.entries[i] = applyExclude(ws.entries[i], false, TODAY); // back to needs_review
    expect(staleActions(ws, TODAY)).toHaveLength(2);
    expect(planActions(ws, TODAY).some((a) => a.type === "file_gstr3b")).toBe(false);
  });

  it("refuses to run an approved filing after the books changed", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    const actions = planActions(ws, TODAY).map(approve);
    expect((executeAction(byType(actions, "file_gstr3b"), ws) as { kind: string }).kind).toBe("gstr3b_ready");
    ws.entries.push(imuEntry(ws));
    expect(() => executeAction(byType(actions, "file_gstr3b"), ws)).toThrow(new ApprovalError("Books changed since you approved; ask the agent again."));
    expect(() => executeAction(byType(actions, "share_with_ca"), ws)).toThrow(/Books changed since you approved/);
  });

  it("proposes a revision when an approved filing no longer matches, and nothing when it does", async () => {
    const { ws } = await demo();
    excludeTricky(ws);
    ws.actions.push(...planActions(ws, TODAY).map(approve));
    expect(planActions(ws, TODAY)).toEqual([]);
    expect(staleActions(ws, TODAY)).toEqual([]); // only pending actions are superseded
    ws.entries.push(imuEntry(ws));
    const titles = planActions(ws, TODAY).map((a) => a.title);
    expect(titles).toHaveLength(2);
    expect(titles.every((t) => t.startsWith("Revised: "))).toBe(true);
  });

  it("stores the superseded reason when a pending action is rejected", async () => {
    const { store, id, ws } = await demo();
    excludeTricky(ws);
    const [a, b] = planActions(ws, TODAY);
    await store.addActions(id, [a, b]);
    const rejected = await store.setActionStatus(id, a.id, "rejected", { superseded: true, reason: SUPERSEDED_REASON });
    expect(rejected.status).toBe("rejected");
    expect(rejected.result).toEqual({ superseded: true, reason: "Books changed after this was proposed" });
    expect((await store.setActionStatus(id, b.id, "rejected")).result).toBeNull();
  });
});
