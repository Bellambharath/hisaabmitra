import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ApprovalError, executeAction, filingPeriod, hashPayload, planActions } from "./agent";
import { itcRisk, runChecks } from "./checks";
import { scanForInjection } from "./injection";
import { entryFromBill } from "./ledger";
import { demoBills, INJECTION_TEXT, SAMPLE_BUSINESS } from "./sample-data";
import { MemoryStore } from "./store";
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
