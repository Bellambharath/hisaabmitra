import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readBill, type BillReadResult } from "@/agents/bill-reader";
import { POST as actionPOST } from "@/app/api/actions/[id]/route";
import { POST as planPOST } from "@/app/api/agent/plan/route";
import { POST as billsPOST } from "@/app/api/bills/route";
import { PATCH as entryPATCH } from "@/app/api/entries/[id]/route";
import { GET as workspaceGET, POST as workspacePOST } from "@/app/api/workspace/route";
import { handle, HttpError } from "./api";
import type { BillExtraction } from "./bill-schema";
import { itcRisk, runChecks } from "./checks";
import { demoBills } from "./sample-data";
import { MemoryStore } from "./store";
import type { AgentAction, LedgerEntry, Workspace } from "./types";

// Route handlers against the in-memory store. The bill reader is mocked: unit
// tests never call Gemini.

vi.mock("@/agents/bill-reader", () => ({ readBill: vi.fn() }));
const mockedRead = vi.mocked(readBill);

const TODAY = "2026-11-29";
const sample = (id: string) => structuredClone(demoBills(TODAY, "2026-10").find((b) => b.id === id)!.bill);
const readResult = (bill: BillExtraction): BillReadResult => ({
  bill, checks: runChecks(bill), itcRisk: itcRisk(bill), model: "test-model", backend: "none", latencyMs: 5, tokens: { input: 0, output: 0 }, costUsd: 0,
});

type Snap = { workspace: Workspace; analysis: { today: string; period: string; gst: { netCash: number; blockers: string[] } } };
const json = async <T = Snap & Record<string, unknown>>(res: Response) => (await res.json()) as T;
const headers = (id: string) => ({ "x-workspace-id": id, "content-type": "application/json" });

async function newWorkspace() {
  const id = randomUUID();
  const res = await workspacePOST(new Request("http://t/api/workspace", { method: "POST", headers: headers(id) }));
  expect(res.status).toBe(200);
  return id;
}
const entries = async (id: string) => (await new MemoryStore().getWorkspace(id))!.entries;
const entryBy = async (id: string, party: string) => (await entries(id)).find((e) => e.partyName === party)!;

function upload(id: string, file: File, save = true) {
  const form = new FormData();
  form.set("bill", file);
  return billsPOST(new Request(`http://t/api/bills${save ? "" : "?save=false"}`, { method: "POST", headers: { "x-workspace-id": id }, body: form }));
}
const png = (bytes = 10, type = "image/png") => new File([new Uint8Array(bytes)], "bill.png", { type });

const patch = (id: string, entryId: string, body: unknown) =>
  entryPATCH(new Request(`http://t/api/entries/${entryId}`, { method: "PATCH", headers: headers(id), body: JSON.stringify(body) }), { params: Promise.resolve({ id: entryId }) });
const plan = (id: string) => planPOST(new Request("http://t/api/agent/plan", { method: "POST", headers: headers(id) }));
const decide = (id: string, actionId: string, decision: string) =>
  actionPOST(new Request(`http://t/api/actions/${actionId}`, { method: "POST", headers: headers(id), body: JSON.stringify({ decision }) }), { params: Promise.resolve({ id: actionId }) });

beforeAll(() => {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "");
});
beforeEach(() => {
  mockedRead.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("workspace route (F2, F32)", () => {
  it("seeds the demo at the pinned date and survives two first loads at once", async () => {
    const id = randomUUID();
    const req = () => workspacePOST(new Request("http://t/api/workspace", { method: "POST", headers: headers(id) }));
    const [a, b] = await Promise.all([req(), req()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await entries(id)).toHaveLength(12);
    const snap = await json(await workspaceGET(new Request("http://t/api/workspace", { headers: headers(id) })));
    expect(snap.analysis.today).toBe("2026-11-29");
    expect(snap.analysis.period).toBe("2026-10");
    expect(snap.analysis.gst.netCash).toBe(12554);
  });
});

describe("bills route", () => {
  it("does not add the pre-loaded tricky bill twice (F3)", async () => {
    const id = await newWorkspace();
    mockedRead.mockResolvedValue(readResult(sample("demo-p5")));
    const body = await json(await upload(id, png()));
    expect(body.saved).toBe(false);
    const existing = await entryBy(id, "Quick Supplies Co");
    expect(body.duplicateOf).toEqual({ id: existing.id, partyName: "Quick Supplies Co", invoiceNo: "QS-0091", invoiceDate: "2026-10-20", source: "sample", status: "needs_review" });
    expect((body.entry as LedgerEntry).injection.length).toBeGreaterThan(0); // the shield still shows
    expect(body.workspace.entries).toHaveLength(12);
    expect(body.analysis.gst.blockers).toHaveLength(1);
  });

  it("reports a duplicate of a bill the owner left out", async () => {
    const id = await newWorkspace();
    await patch(id, (await entryBy(id, "Quick Supplies Co")).id, { exclude: true });
    mockedRead.mockResolvedValue(readResult(sample("demo-p5")));
    const body = await json<{ duplicateOf: { status: string } }>(await upload(id, png()));
    expect(body.duplicateOf.status).toBe("excluded");
  });

  it("never dedupes or saves with save=false", async () => {
    const id = await newWorkspace();
    mockedRead.mockResolvedValue(readResult(sample("demo-p5")));
    const body = await json(await upload(id, png(), false));
    expect(body).toMatchObject({ saved: false, duplicateOf: null });
    expect(body.workspace).toBeUndefined();
    expect(await entries(id)).toHaveLength(12);
  });

  it("adds a new bill, normalising a day-first date (F7)", async () => {
    const id = await newWorkspace();
    const bill = sample("demo-p3");
    bill.invoice_number = "NPI/2026/3400";
    bill.invoice_date = "30/10/2026";
    mockedRead.mockResolvedValue(readResult(bill));
    const body = await json(await upload(id, png()));
    expect(body.saved).toBe(true);
    expect(body.duplicateOf).toBeNull();
    expect((body.entry as LedgerEntry).invoiceDate).toBe("2026-10-30");
    expect(body.workspace.entries).toHaveLength(13);
  });

  it("keeps the workspace working after a sale bill with a garbled date", async () => {
    const id = await newWorkspace();
    const bill = sample("demo-s3");
    bill.invoice_number = "AT/26-27/0999";
    bill.invoice_date = "2026-13-05";
    mockedRead.mockResolvedValue(readResult(bill));
    const res = await upload(id, png());
    expect(res.status).toBe(200);
    const entry = (await json(res)).entry as LedgerEntry;
    expect(entry.kind).toBe("sale");
    expect(entry.invoiceDate).toBeNull();
    expect(entry.status).toBe("needs_review");
    expect(entry.reviewReasons.some((r) => /date/i.test(r))).toBe(true);
    expect((await workspaceGET(new Request("http://t/api/workspace", { headers: headers(id) }))).status).toBe(200);
  });

  it("refuses big files and wrong types with plain messages (F12)", async () => {
    const id = await newWorkspace();
    const big = await upload(id, png(4 * 1024 * 1024 + 1));
    expect(big.status).toBe(413);
    expect((await json<{ error: string }>(big)).error).toMatch(/larger than 4 MB/);
    const gif = await upload(id, png(10, "image/gif"));
    expect(gif.status).toBe(415);
    expect(mockedRead).not.toHaveBeenCalled();
  });

  it("caps a workspace at 25 photo bills before calling the AI", async () => {
    const id = await newWorkspace();
    const template = (await entries(id))[0];
    await new MemoryStore().addEntries(id, Array.from({ length: 25 }, () => ({ ...template, id: randomUUID(), source: "photo" as const })));
    const res = await upload(id, png());
    expect(res.status).toBe(429);
    expect((await json<{ error: string }>(res)).error).toMatch(/25 photo bills/);
    expect(mockedRead).not.toHaveBeenCalled();
    mockedRead.mockResolvedValue(readResult(sample("demo-p5")));
    expect((await upload(id, png(), false)).status).toBe(200); // read-only still works
  });

  it("maps AI errors to 503 (busy) and 502 (unreadable) without leaking details", async () => {
    const id = await newWorkspace();
    mockedRead.mockRejectedValueOnce(new Error("got status: 503 UNAVAILABLE. The model is overloaded."));
    const busy = await upload(id, png());
    expect(busy.status).toBe(503);
    expect((await json<{ error: string }>(busy)).error).toBe("The AI reader is busy right now. Please try again in a minute.");
    mockedRead.mockRejectedValueOnce(new Error("The model's answer did not match the bill schema: secret detail"));
    const bad = await upload(id, png());
    expect(bad.status).toBe(502);
    expect((await json<{ error: string }>(bad)).error).toBe("Could not read this bill. Try a clearer, flatter photo.");
  });
});

describe("entries route (F4, F7)", () => {
  it("leaves a bill out, refuses to mark it reviewed, and undoes it", async () => {
    const id = await newWorkspace();
    const q = await entryBy(id, "Quick Supplies Co");
    const out = await json(await patch(id, q.id, { exclude: true }));
    const e = out.workspace.entries.find((x) => x.id === q.id)!;
    expect(e.status).toBe("excluded");
    expect(e.reviewReasons.at(-1)).toBe("Left out of books by owner on 29 Nov 2026");
    expect(out.analysis.gst.blockers).toEqual([]);
    const refused = await patch(id, q.id, { markReviewed: true });
    expect(refused.status).toBe(400);
    const back = await json(await patch(id, q.id, { exclude: false }));
    expect(back.workspace.entries.find((x) => x.id === q.id)!.status).toBe("needs_review");
  });

  it("rejects dates that are not real calendar dates", async () => {
    const id = await newWorkspace();
    const q = await entryBy(id, "Sharma Sweets & Namkeen");
    expect((await patch(id, q.id, { paidOn: "2026-13-45" })).status).toBe(400);
    expect((await patch(id, q.id, { acceptedOn: "2026-11-31" })).status).toBe(400);
    expect((await patch(id, q.id, { paidOn: "2026-11-28" })).status).toBe(200);
  });
});

describe("plan and action routes (F5)", () => {
  const actionsOf = (s: Snap) => s.workspace.actions;
  const gstr3b = (actions: AgentAction[]) => actions.filter((a) => a.type === "file_gstr3b");

  it("supersedes a stale pending proposal and proposes the new figures", async () => {
    const id = await newWorkspace();
    await patch(id, (await entryBy(id, "Quick Supplies Co")).id, { exclude: true });
    const first = await json(await plan(id));
    expect(gstr3b(actionsOf(first)).map((a) => a.payload.total_cash)).toEqual([12554]);
    expect(await json(await plan(id))).toMatchObject({ proposed: 0, superseded: 0 });

    const masala = sample("demo-p1");
    Object.assign(masala, { supplier: { ...masala.supplier, name: "Indore Masala Udyog", gstin: "23AADFI5172R1ZZ" }, invoice_number: "IMU/7765", invoice_date: "2026-10-19", taxable_value: 15300, cgst: 382.5, sgst: 382.5, total: 16065, line_items: [{ ...masala.line_items[0], description: "Haldi powder", quantity: 1, rate: 15300, amount: 15300, gst_rate: 5 }] });
    mockedRead.mockResolvedValue(readResult(masala));
    expect((await json(await upload(id, png()))).saved).toBe(true);

    const second = await json(await plan(id));
    expect(second.superseded).toBe(2);
    const [old, fresh] = gstr3b(actionsOf(second));
    expect(old.status).toBe("rejected");
    expect(old.result).toEqual({ superseded: true, reason: "Books changed after this was proposed" });
    expect(fresh.status).toBe("pending");
    expect(fresh.payload.total_cash).toBe(11789);
  });

  it("refuses to run an approval the books no longer support (403)", async () => {
    const id = await newWorkspace();
    const q = await entryBy(id, "Quick Supplies Co");
    await patch(id, q.id, { exclude: true });
    const [filing] = gstr3b(actionsOf(await json(await plan(id))));
    expect((await decide(id, filing.id, "approve")).status).toBe(200);
    await patch(id, q.id, { exclude: false });
    const run = await decide(id, filing.id, "run");
    expect(run.status).toBe(403);
    expect((await json<{ error: string }>(run)).error).toBe("Books changed since you approved; ask the agent again.");
    expect((await decide(id, filing.id, "approve")).status).toBe(409);
  });
});

describe("handle()", () => {
  it("passes owner-facing errors through and hides unexpected ones behind a reference", async () => {
    const known = await handle(async () => { throw new HttpError(418, "Plain words."); });
    expect([known.status, (await json<{ error: string }>(known)).error]).toEqual([418, "Plain words."]);
    const unknown = await handle(async () => { throw new Error('duplicate key value violates unique constraint "entries_pkey"'); });
    expect(unknown.status).toBe(500);
    expect((await json<{ error: string }>(unknown)).error).toMatch(/^Something went wrong \(ref [0-9A-F]{6}\)$/);
  });
});
