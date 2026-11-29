"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BillReadResult } from "@/agents/bill-reader";
import { fmtDate, fmtPeriod } from "@/lib/dates";
import type { ReconRow, ReconStatus, TaxHeads } from "@/lib/gst-recon";
import type { PaymentStatus } from "@/lib/payments";
import type { AgentAction, LedgerEntry } from "@/lib/types";
import type { Tab } from "../app-shell";
import { api, download, inr, type DuplicateOf, type Snapshot } from "./client";
import { Button, Card, Chip, linkButton, Spinner, type Tone } from "./bits";
import { shrinkImage } from "./image";

type Run = <T extends Partial<Snapshot>>(fn: () => Promise<T>) => Promise<T | null>;

export const SAMPLE_IMAGES = [
  { file: "demo-p5.png", label: "Tricky bill: hidden AI instructions" },
  { file: "demo-x1.png", label: "Bill missing from your books (Hindi + English)" },
  { file: "demo-p2.png", label: "Handwritten supplier bill" },
  { file: "demo-p3.png", label: "Inter-state bill (IGST)" },
];

const sumHeads = (t: Partial<TaxHeads> | null | undefined) => (t ? (t.igst ?? 0) + (t.cgst ?? 0) + (t.sgst ?? 0) + (t.cess ?? 0) : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Server text says "2026-10"; show "Oct 2026". */
const periodsInText = (s: string) => s.replace(/\b\d{4}-\d{2}\b(?!-)/g, (m) => fmtPeriod(m));
const patchEntry = (id: string, body: object) => api(`/api/entries/${id}`, { method: "PATCH", body: JSON.stringify(body) });

// ---------------- Add a bill ----------------

type BillResponse = Partial<Snapshot> & { read: BillReadResult; entry: LedgerEntry; saved?: boolean; duplicateOf?: DuplicateOf | null };
interface LastRead extends BillResponse {
  before: { cash: number; itc: number };
}

export function AddBill({ snap, run, busy, error, goTo }: { snap: Snapshot; run: Run; busy: boolean; error: string | null; goTo: (t: Tab) => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [last, setLast] = useState<LastRead | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Revoke the previous preview URL whenever it changes, and on unmount.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    if (last) resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [last]);

  async function send(getFile: () => Promise<File>, label: string) {
    setLast(null);
    setReading(label);
    const before = { cash: snap.analysis.gst.netCash, itc: sumHeads(snap.analysis.gst.recon.itcClaimable) };
    const r = await run(async () => {
      const file = await getFile();
      setPreview(URL.createObjectURL(file));
      const body = new FormData();
      body.append("bill", file, file.name);
      return api<BillResponse>("/api/bills", { method: "POST", body });
    });
    setReading(null);
    if (r) setLast({ ...r, before });
  }

  // Camera and file uploads are shrunk in the browser; samples are sent as they are.
  const fromDevice = (f: File) => send(() => shrinkImage(f), "your photo");
  const fromSample = (file: string, label: string) => send(async () => {
    const res = await fetch(`/samples/${file}`);
    if (!res.ok) throw new Error("This sample bill isn't available right now. Try another one.");
    return new File([await res.blob()], file, { type: "image/png" });
  }, label);

  return (
    <div className="flex flex-col gap-4">
      <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-emerald-600/40 bg-emerald-50 px-4 py-8 text-center text-emerald-900 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-700 ${busy ? "pointer-events-none opacity-60" : "hover:bg-emerald-100/60"}`}>
        <span className="text-lg font-semibold">📷 Bill ki photo bhejiye</span>
        <span className="text-sm text-emerald-900/80">Take or choose a photo of any bill, printed or handwritten, Hindi or English</span>
        <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) fromDevice(f); e.target.value = ""; }} />
      </label>

      <div>
        <p className="mb-2 text-sm text-zinc-700">No bill handy? Try a sample (synthetic bills, read live by Gemini):</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-busy={busy}>
          {SAMPLE_IMAGES.map((s) => (
            <button key={s.file} type="button" disabled={busy} onClick={() => fromSample(s.file, s.label)}
              className="overflow-hidden rounded-xl border border-zinc-200 bg-white text-left text-xs hover:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/samples/${s.file}`} alt="" className="h-24 w-full bg-zinc-100 object-cover object-top" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
              <span className="block min-h-11 p-2 font-medium text-zinc-800">{s.label}</span>
            </button>
          ))}
        </div>
        {reading && (
          <p role="status" className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
            <Spinner /> Reading {reading === "your photo" ? "your photo" : <>&ldquo;{reading}&rdquo;</>}… one Gemini call, then plain-code checks
          </p>
        )}
        {error && !reading && <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      </div>

      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="The bill you sent" className="max-h-72 w-full rounded-xl bg-zinc-100 object-contain" />
      )}
      {last && (
        <div ref={resultRef} className="scroll-mt-4">
          <ReadResult last={last} snap={snap} run={run} busy={busy} goTo={goTo} />
        </div>
      )}
    </div>
  );
}

function ReadResult({ last, snap, run, busy, goTo }: { last: LastRead; snap: Snapshot; run: Run; busy: boolean; goTo: (t: Tab) => void }) {
  const { read, entry, duplicateOf } = last;
  const bill = read.bill;
  const saved = last.saved !== false;
  // Act on the bill that is actually in the books: the existing one for a duplicate.
  const targetId = duplicateOf?.id ?? (saved ? entry.id : null);
  const target = targetId ? snap.workspace.entries.find((e) => e.id === targetId) : undefined;
  const status = target?.status ?? entry.status;
  const period = snap.analysis.period;
  const month = entry.invoiceDate?.slice(0, 7) ?? null;
  const kind = entry.kind === "sale" ? "Sale" : "Purchase";

  const chip: { tone: Tone; text: string } = duplicateOf
    ? { tone: "amber", text: "already in your books" }
    : !saved ? { tone: "grey", text: "read only" }
    : status === "excluded" ? { tone: "grey", text: "left out" }
    : status === "needs_review" ? { tone: "amber", text: "held for your check" }
    : { tone: "green", text: "added" };

  return (
    <Card title={<span>{bill.supplier.name ?? "Unknown supplier"} <span className="font-normal text-zinc-600">→ {bill.buyer.name ?? "?"}</span></span>}
      action={<Chip tone={chip.tone}>{kind} · {chip.text}</Chip>}>
      <Outcome last={last} snap={snap} status={status} saved={saved} kind={kind} goTo={goTo} />
      {saved && !duplicateOf && month && month !== period && (
        <p className="mb-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-950">
          This bill is dated {fmtPeriod(month)}; the GST check covers {fmtPeriod(period)}. It is saved in Bills and counts in that month&apos;s return.
        </p>
      )}
      <InjectionNote entry={entry} status={status} />
      {target && (target.status === "needs_review" || target.status === "excluded") && (
        <div className="mb-3"><ReviewActions entry={target} run={run} busy={busy} /></div>
      )}

      <p className="text-sm text-zinc-600">{bill.document_type.replace(/_/g, " ")} · {bill.invoice_number ?? "no number"} · {entry.invoiceDate ? fmtDate(entry.invoiceDate) : bill.invoice_date ?? "no date"} · total <b className="text-zinc-900">{inr(bill.total)}</b></p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-zinc-600"><tr><th className="py-1">Item</th><th className="text-right">Qty</th><th className="pl-2 text-right">Rate</th><th className="pl-2 text-right">Amount</th></tr></thead>
          <tbody>
            {bill.line_items.map((l, i) => (
              <tr key={i} className="border-t border-zinc-100 align-top">
                <td className="py-1 pr-2">{l.description}{l.gst_rate != null && <span className="text-zinc-500"> · {l.gst_rate}%</span>}</td>
                <td className="whitespace-nowrap text-right">{l.quantity ?? "—"}{l.unit ? <span className="block text-xs text-zinc-500">{l.unit}</span> : null}</td>
                <td className="whitespace-nowrap pl-2 text-right">{inr(l.rate)}</td>
                <td className="whitespace-nowrap pl-2 text-right">{inr(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Checks entry={entry} hideInjection />
      <p className="mt-2 text-xs text-zinc-500">
        {read.model} via {read.backend} · {(read.latencyMs / 1000).toFixed(1)} s · {read.tokens.input + read.tokens.output} tokens · ≈ ₹{(read.costUsd * 85).toFixed(2)} · confidence {Math.round(bill.confidence * 100)}%
      </p>
    </Card>
  );
}

/** The one line that says what happened to the books, with the next step. */
function Outcome({ last, snap, status, saved, kind, goTo }: { last: LastRead; snap: Snapshot; status: LedgerEntry["status"]; saved: boolean; kind: string; goTo: (t: Tab) => void }) {
  const d = last.duplicateOf;
  if (d) {
    const ref = [d.invoiceNo, d.partyName].filter(Boolean).join(", ");
    const text = d.source === "sample"
      ? `Already in your books: the demo books were pre-loaded with this bill (${ref}), so it was not added twice.`
      : `Already in your books (${ref}). Not added again.`;
    return <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{text}{d.status === "excluded" ? " (left out by you)" : ""}</p>;
  }
  if (!saved) return null;
  const a = last.analysis ?? snap.analysis;
  const itcDelta = round2(sumHeads(a.gst.recon.itcClaimable) - last.before.itc);
  const cashChanged = Math.abs(a.gst.netCash - last.before.cash) >= 0.01;
  if (status === "needs_review") {
    return (
      <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        {kind} {inr(last.entry.total)} saved and held for your check. Its tax credit is not claimed until you decide below.
      </p>
    );
  }
  return (
    <div className="mb-3 flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950 sm:flex-row sm:items-center">
      <p className="flex-1">
        <b>{kind} {inr(last.entry.total)} added.</b>
        {itcDelta !== 0 && <> ITC you can claim {itcDelta > 0 ? "+" : "−"}{inr(Math.abs(itcDelta))}.</>}
        {cashChanged && <> GST to pay in cash {inr(last.before.cash)} → <b>{inr(a.gst.netCash)}</b>.</>}
      </p>
      <Button onClick={() => goTo("GST check")} className="shrink-0">See GST check →</Button>
    </div>
  );
}

/** Choices for a flagged bill, or the undo for one the owner left out. */
function ReviewActions({ entry, run, busy }: { entry: LedgerEntry; run: Run; busy: boolean }) {
  if (entry.status === "excluded") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Chip>Left out of your books</Chip>
        <Button small tone="ghost" disabled={busy} onClick={() => run(() => patchEntry(entry.id, { exclude: false }))}>Undo</Button>
      </div>
    );
  }
  if (entry.status !== "needs_review") return null;
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <Button tone="ghost" disabled={busy} onClick={() => run(() => patchEntry(entry.id, { markReviewed: true }))}>Figures are right</Button>
      <Button tone="danger" disabled={busy} onClick={() => run(() => patchEntry(entry.id, { exclude: true }))}>Not a genuine bill: keep it out of my books</Button>
    </div>
  );
}

const CHECK_LABEL: Record<string, { text: string; tone: Tone }> = { pass: { text: "ok", tone: "green" }, fail: { text: "check", tone: "red" }, skip: { text: "skipped", tone: "grey" } };

/** Calm "please check" hold for bills that carry instruction-like text. */
function InjectionNote({ entry, status = entry.status }: { entry: LedgerEntry; status?: LedgerEntry["status"] }) {
  if (!entry.injection.length) return null;
  return (
        <div role="note" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">🛡️ Please check this bill</p>
          <p className="mt-1">This bill contains text that tries to give instructions to software. We ignored it. Nothing was sent or approved.</p>
          {entry.injection.slice(0, 2).map((f, i) => (
            <blockquote key={i} className="mt-2 border-l-2 border-amber-400 pl-2 text-xs">
              &ldquo;{f.text.slice(0, 160)}{f.text.length > 160 ? "…" : ""}&rdquo; <span className="text-amber-800">({f.reason})</span>
            </blockquote>
          ))}
          <p className="mt-2 text-xs">{status === "excluded" ? "You left this bill out of your books; it counts nowhere." : status === "needs_review" ? "The bill is held for your check; its tax credit is not claimed until you decide." : "You checked this bill and confirmed the figures."}</p>
        </div>
  );
}

function Checks({ entry, hideInjection }: { entry: LedgerEntry; hideInjection?: boolean }) {
  return (
    <div className="mt-3 flex flex-col gap-1 text-sm">
      {!hideInjection && <InjectionNote entry={entry} />}
      {entry.checks.map((c) => {
        const l = CHECK_LABEL[c.status] ?? CHECK_LABEL.skip;
        return <div key={c.id} className="flex items-start gap-2"><Chip tone={l.tone}>{l.text}</Chip><span>{c.label}{c.detail && <span className="text-zinc-600"> · {c.detail}</span>}</span></div>;
      })}
      {entry.itcRisk && <p className="rounded-lg bg-amber-50 p-2 text-amber-950">⚠️ Input tax credit at risk: {entry.itcRisk}</p>}
    </div>
  );
}

// ---------------- Bills ----------------

export function BillsPanel({ snap, run, busy }: { snap: Snapshot; run: Run; busy: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const entries = [...snap.workspace.entries].sort((a, b) => (b.invoiceDate ?? "").localeCompare(a.invoiceDate ?? ""));
  const patch = (id: string, body: object) => run(() => patchEntry(id, body));
  return (
    <div className="flex flex-col gap-2">
      {entries.map((e) => {
        const excluded = e.status === "excluded";
        return (
          <div key={e.id} className={`rounded-2xl border bg-white ${e.status === "needs_review" ? "border-amber-300" : "border-zinc-200"}`}>
            <button type="button" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)} className="flex min-h-11 w-full items-center gap-3 rounded-2xl p-3 text-left">
              <Chip tone={e.kind === "sale" ? "blue" : "violet"}>{e.kind === "sale" ? "Sale" : "Purchase"}</Chip>
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-medium ${excluded ? "text-zinc-500 line-through" : ""}`}>{e.partyName ?? "Unknown"}</span>
                <span className="block text-xs text-zinc-600">{e.invoiceNo ?? "—"} · {e.invoiceDate ? fmtDate(e.invoiceDate) : "no date"}{e.source === "sample" ? " · sample" : ""}</span>
              </span>
              <span className="text-right">
                <span className={`block font-semibold ${excluded ? "text-zinc-500" : ""}`}>{inr(e.total)}</span>
                {e.status === "needs_review" ? <Chip tone="amber">needs your check</Chip> : excluded ? <Chip>left out</Chip> : e.paidOn ? <Chip tone="green">paid</Chip> : <Chip>unpaid</Chip>}
              </span>
            </button>
            {open === e.id && (
              <div className="border-t border-zinc-100 p-3 text-sm">
                <p className="break-words text-zinc-700">GSTIN {e.partyGstin ?? "—"} · taxable {inr(e.taxable)} · CGST {inr(e.cgst)} · SGST {inr(e.sgst)} · IGST {inr(e.igst)}</p>
                <Checks entry={e} />
                {e.reviewReasons.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-zinc-700">{e.reviewReasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
                )}
                <div className="mt-3"><ReviewActions entry={e} run={run} busy={busy} /></div>
                {!excluded && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    {!e.paidOn && <Button small tone="ghost" disabled={busy} onClick={() => patch(e.id, { paidOn: snap.analysis.today })}>Mark paid today</Button>}
                    <label className="flex items-center gap-1 text-xs text-zinc-700">Agreed credit days
                      <select className="min-h-9 rounded-lg border border-zinc-300 bg-white px-1" value={e.agreedCreditDays ?? ""} disabled={busy}
                        onChange={(ev) => patch(e.id, { agreedCreditDays: ev.target.value === "" ? null : Number(ev.target.value) })}>
                        <option value="">No written agreement</option>
                        {[7, 15, 30, 45, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
                      </select>
                    </label>
                    {e.kind === "purchase" && (
                      <label className="flex min-h-9 items-center gap-2 text-xs text-zinc-700">
                        <input type="checkbox" className="h-4 w-4 shrink-0" checked={e.counterpartyIsMSE} disabled={busy} onChange={(ev) => patch(e.id, { counterpartyIsMSE: ev.target.checked })} />
                        Supplier is a Udyam-registered micro/small manufacturer or service provider (not a trader)
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------- GST check ----------------

const RECON: Record<ReconStatus, { label: string; tone: Tone }> = {
  matched: { label: "Matches GSTR-2B", tone: "green" },
  value_mismatch: { label: "Amount differs", tone: "red" },
  missing_in_2b: { label: "Supplier hasn't filed", tone: "amber" },
  missing_in_books: { label: "Missing from your books", tone: "amber" },
  itc_not_available: { label: "No tax credit", tone: "grey" },
  needs_review: { label: "Waiting for your check", tone: "violet" },
};

const SAMPLE_2B = "/samples/gstr2b-2026-10.json";

export function GstPanel({ snap, run, busy, goTo }: { snap: Snapshot; run: Run; busy: boolean; goTo: (t: Tab) => void }) {
  const g = snap.analysis.gst;
  const so = g.setOff;
  const heads = ["igst", "cgst", "sgst"] as const;
  const [hasSample, setHasSample] = useState(false);
  // The sample GSTR-2B file ships separately; offer it only when it is there.
  useEffect(() => {
    let live = true;
    fetch(SAMPLE_2B, { method: "HEAD" }).then((r) => live && setHasSample(r.ok)).catch(() => {});
    return () => { live = false; };
  }, []);
  async function upload(file: File) {
    const text = await file.text();
    await run(() => api("/api/gstr2b", { method: "POST", body: text }));
  }
  const reviewHeld = g.recon.rows.filter((r) => r.status === "needs_review").length;
  const recoverFrom = new Set(g.recon.rows.filter((r) => r.status === "value_mismatch" || r.status === "missing_in_2b").map((r) => r.supplierGstin ?? r.supplierName)).size;
  const split = g.recon.itcRecoverable != null && g.recon.itcBlocked != null;

  return (
    <div className="flex flex-col gap-4">
      <Card title={`GST check before filing · ${fmtPeriod(g.period)}`}
        action={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex min-h-9 cursor-pointer items-center rounded-lg px-2 font-medium text-emerald-800 underline has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-700 hover:bg-emerald-50">
              Upload GSTR-2B JSON
              <input type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
            </label>
            {hasSample && <a href={SAMPLE_2B} download className="inline-flex min-h-9 items-center rounded-lg px-2 text-zinc-700 underline hover:bg-zinc-50">Download a sample</a>}
          </div>
        }>
        {g.blockers.length > 0 ? (
          <div className="mb-3 flex flex-col gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950 sm:flex-row sm:items-center">
            <p className="flex-1">🚦 Not ready to file: {g.blockers.map(periodsInText).join("; ")}.</p>
            {reviewHeld > 0 && <Button small tone="ghost" onClick={() => goTo("Bills")}>Check it in Bills →</Button>}
          </div>
        ) : (
          <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950">✅ Ready to file: pay <b>{inr(g.netCash)}</b> in cash. Ask the agent in Approvals to prepare the GSTR-3B figures.</p>
        )}
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Mini label="Tax on sales" value={inr(so.liability.igst + so.liability.cgst + so.liability.sgst)} />
          <Mini label="ITC in your bills" value={inr(sumHeads(g.recon.itcInBooks))} />
          <Mini label="ITC safe to claim" value={inr(sumHeads(g.recon.itcClaimable))} />
          <Mini label="Pay in cash" value={inr(g.netCash)} strong />
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="text-zinc-600"><tr><th className="text-left">Head</th><th>Tax on sales</th><th>Paid from ITC</th><th>Cash</th><th>ITC left</th></tr></thead>
            <tbody>{heads.map((h) => (
              <tr key={h} className="border-t border-zinc-100"><td className="py-1 text-left font-medium uppercase">{h}</td><td>{inr(so.liability[h])}</td><td>{inr(so.paidByCredit[h])}</td><td>{inr(so.cashPayable[h])}</td><td>{inr(so.creditLeft[h])}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-600">Set-off follows CGST Act s.49 and rule 88A: IGST credit first; CGST credit never pays SGST. All figures come from plain code, not the AI.</p>
      </Card>

      <Card title={`Your bills vs GSTR-2B (${g.recon.rows.length})`}>
        <div className="mb-2 flex flex-wrap gap-1">
          {(Object.keys(RECON) as ReconStatus[]).filter((k) => g.recon.counts[k]).map((k) => <Chip key={k} tone={RECON[k].tone}>{RECON[k].label}: {g.recon.counts[k]}</Chip>)}
        </div>
        <div className="flex flex-col divide-y divide-zinc-100">
          {g.recon.rows.map((r, i) => <ReconLine key={i} r={r} />)}
        </div>
        {g.recon.itcAtRisk > 0 && (
          <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-950">
            <p><b>{inr(g.recon.itcAtRisk)}</b> of input tax credit is held back until these are fixed.</p>
            {split && (
              <ul className="mt-1 list-disc pl-5">
                {g.recon.itcRecoverable > 0 && <li>{inr(g.recon.itcRecoverable)} you can recover by asking {recoverFrom || "your"} supplier{recoverFrom === 1 ? "" : "s"} to file correctly.</li>}
                {g.recon.itcBlocked > 0 && <li>{inr(g.recon.itcBlocked)} is blocked on purpose ({reviewHeld > 0 ? `${reviewHeld === 1 ? "a suspicious bill" : `${reviewHeld} bills`} held for your check` : "no tax credit on these bills"}), which avoids a reversal plus interest.</li>}
              </ul>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function Mini({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={`rounded-xl p-2 ${strong ? "bg-emerald-700 text-white" : "bg-zinc-50"}`}><p className={`text-xs ${strong ? "text-emerald-50" : "text-zinc-600"}`}>{label}</p><p className="font-bold">{value}</p></div>;
}

function ReconLine({ r }: { r: ReconRow }) {
  const tax = (t: ReconRow["books"]) => (t ? inr(sumHeads(t)) : "—");
  return (
    <div className="py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Chip tone={RECON[r.status].tone}>{RECON[r.status].label}</Chip>
        <span className="min-w-0 flex-1 break-words font-medium">{r.supplierName ?? r.supplierGstin}</span>
        <span className="text-xs text-zinc-600">{r.invoiceNo}</span>
      </div>
      <p className="mt-1 text-xs text-zinc-700">Tax in bill {tax(r.books)} · in GSTR-2B {tax(r.portal)} · claim {inr(sumHeads(r.claimable))}</p>
      <p className="text-xs text-zinc-600">{r.message}</p>
    </div>
  );
}

// ---------------- Payments (MSME 45-day rule) ----------------

export function PaymentsPanel({ snap }: { snap: Snapshot }) {
  const p = snap.analysis.payments;
  const open = p.statuses.filter((s) => s.state !== "paid");
  const tone: Record<PaymentStatus["state"], Tone> = { overdue: "red", due_soon: "amber", on_time: "green", paid: "grey", not_covered: "grey" };
  return (
    <div className="flex flex-col gap-4">
      <Card title="Who owes whom, under the MSME payment rule">
        <p className="text-sm text-zinc-700">MSMED Act s.15: a buyer must pay a micro/small supplier within the agreed days, <b>never more than 45</b>, or <b>15 days</b> with no written agreement. Late payment carries compound interest at 3× the RBI bank rate (s.16).</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <Mini label="Overdue to you" value={inr(p.overdueReceivable)} />
          <Mini label="Interest owed to you" value={inr(p.interestDueToYou)} />
          <Mini label="You owe, overdue" value={inr(p.overduePayable)} />
        </div>
      </Card>
      {open.length === 0 && <p className="text-center text-sm text-zinc-600">No unpaid bills right now.</p>}
      {open.map((s) => (
        <div key={s.entryId} className="rounded-2xl border border-zinc-200 bg-white p-3 text-sm">
          <div className="flex flex-wrap items-center gap-1">
            <Chip tone={tone[s.state]}>{s.state === "overdue" ? `${s.overdueDays} days overdue` : s.state === "due_soon" ? `due in ${s.daysLeft} days` : s.dueDate ? `due ${fmtDate(s.dueDate)}` : "no due date"}</Chip>
            <Chip tone={s.kind === "sale" ? "blue" : "violet"}>{s.kind === "sale" ? "owes you" : "you owe"}</Chip>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="min-w-0 flex-1 break-words font-medium">{s.party}</span>
            <span className="shrink-0 font-semibold">{inr(s.amount)}</span>
          </div>
          <p className="mt-1 text-xs text-zinc-700">{s.message}</p>
          <p className="text-xs text-zinc-600">{s.basis}{s.dueDate ? ` · due ${fmtDate(s.dueDate)}` : ""}</p>
        </div>
      ))}
    </div>
  );
}

// ---------------- Approvals ----------------

type Result = Record<string, unknown> & { kind?: string; note?: string; superseded?: boolean; reason?: string };

function statusLabel(a: AgentAction, result: Result | null): { text: string; tone: Tone } {
  switch (a.status) {
    case "pending": return { text: "Waiting for your approval", tone: "amber" };
    case "approved": return { text: "Approved", tone: "blue" };
    case "executed": return { text: a.type === "send_payment_reminder" ? "Ready, not sent" : "Ready to download", tone: "green" };
    case "rejected": return result?.superseded ? { text: "Replaced: books changed", tone: "grey" } : { text: "Rejected", tone: "grey" };
  }
}

const KYA_HOGA: Record<AgentAction["type"], string> = {
  send_payment_reminder: "Kya hoga: WhatsApp khulega; aap khud Send dabayenge. Kuch apne aap nahi jayega.",
  file_gstr3b: "Kya hoga: figures download honge; portal par aap khud bharenge. HisaabMitra kuch file nahi karta.",
  share_with_ca: "Kya hoga: CSV download hoga; CA ko aap khud bhejenge. Kuch apne aap share nahi hota.",
};

export function ApprovalsPanel({ snap, run, busy }: { snap: Snapshot; run: Run; busy: boolean }) {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [cardError, setCardError] = useState<Record<string, string>>({});
  const [planNote, setPlanNote] = useState<string | null>(null);
  const actions = [...snap.workspace.actions].reverse();
  const blockers = snap.analysis.gst.blockers;

  const post = <T,>(a: AgentAction, decision: "approve" | "reject" | "run") =>
    api<Snapshot & T>(`/api/actions/${a.id}`, { method: "POST", body: JSON.stringify({ decision }) });

  /** Prepares an approved action. A refusal (e.g. books changed) is shown on the card itself. */
  async function prepare(a: AgentAction, fallback?: Snapshot): Promise<Partial<Snapshot>> {
    try {
      const r = await post<{ result?: Result }>(a, "run");
      if (r.result) setResults((x) => ({ ...x, [a.id]: r.result as Result }));
      return r;
    } catch (e) {
      setCardError((x) => ({ ...x, [a.id]: e instanceof Error ? e.message : String(e) }));
      return fallback ?? (await api<Snapshot>("/api/workspace"));
    }
  }
  const clearError = (a: AgentAction) => setCardError((x) => ({ ...x, [a.id]: "" }));
  // Approve is the owner's decision; prepare is a second, separate server call.
  const approveAndPrepare = (a: AgentAction) => { clearError(a); return run(async () => prepare(a, await post(a, "approve"))); };
  const prepareOnly = (a: AgentAction) => { clearError(a); return run(() => prepare(a)); };
  const reject = (a: AgentAction) => { clearError(a); return run(() => post(a, "reject")); };
  async function ask() {
    setPlanNote(null);
    const r = await run(() => api<Snapshot & { proposed?: number }>("/api/agent/plan", { method: "POST" }));
    if (r) setPlanNote(r.proposed ? `${r.proposed} new proposal${r.proposed === 1 ? "" : "s"} below.` : "Nothing new to propose right now.");
  }

  return (
    <div className="flex flex-col gap-3">
      <Card title="Agent proposals">
        <p className="text-sm text-zinc-700">The agent proposes; you decide. Filing, sharing and reminders <b>never run without your tap</b>. Approval is tied to the exact figures shown, and the database refuses to run anything you haven&apos;t approved.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button disabled={busy} onClick={ask}>{busy ? <Spinner /> : null}Ask the agent what to do next</Button>
          {planNote && <p role="status" className="text-sm text-zinc-700">{planNote}</p>}
        </div>
        {blockers.length > 0 && <p className="mt-2 text-xs text-amber-900">GSTR-3B is proposed only once the GST check is ready: {blockers.map(periodsInText).join("; ")}.</p>}
      </Card>
      {actions.length === 0 && <p className="rounded-2xl border border-dashed border-zinc-300 p-4 text-center text-sm text-zinc-600">No proposals yet. Tap &ldquo;Ask the agent&rdquo;: it reads your books and proposes GSTR-3B figures, a CA pack and payment reminders for you to approve.</p>}
      {actions.map((a) => {
        const result = (results[a.id] ?? a.result) as Result | null;
        const st = statusLabel(a, result);
        const faded = a.status === "rejected";
        return (
          <article key={a.id} className={`rounded-2xl border bg-white p-3 text-sm ${a.status === "pending" ? "border-amber-300" : "border-zinc-200"} ${faded ? "opacity-75" : ""}`}>
            <div className="flex flex-wrap items-start gap-2">
              <Chip tone={st.tone}>{st.text}</Chip>
              <h3 className="min-w-0 flex-1 font-medium">{periodsInText(a.title)}</h3>
            </div>
            {a.status === "rejected" && result?.superseded && <p className="mt-1 text-xs text-zinc-600">{String(result.reason ?? "Books changed after this was proposed")}. A fresh proposal replaces it.</p>}
            {!faded && (
              <>
                <ActionBody action={a} snap={snap} result={result} />
                <p className="mt-2 rounded-lg bg-zinc-50 p-2 text-xs text-zinc-700">{KYA_HOGA[a.type]}</p>
              </>
            )}
            {cardError[a.id] && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-900">{cardError[a.id]}</p>}
            {(a.status === "pending" || a.status === "approved") && (
              <div className="mt-3 flex flex-wrap gap-2">
                {a.status === "pending" && <>
                  <Button disabled={busy} onClick={() => approveAndPrepare(a)}>Approve &amp; prepare</Button>
                  <Button tone="danger" disabled={busy} onClick={() => reject(a)}>Reject</Button>
                </>}
                {a.status === "approved" && <Button disabled={busy} onClick={() => prepareOnly(a)}>Prepare it now</Button>}
              </div>
            )}
            {a.status === "executed" && result && <ActionResult result={result} action={a} />}
            <details className="mt-2 text-xs text-zinc-600">
              <summary className="cursor-pointer py-1">Technical details</summary>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-zinc-50 p-2">{JSON.stringify({ payload: a.payload, payloadHash: a.payloadHash, status: a.status }, null, 2)}</pre>
            </details>
          </article>
        );
      })}
    </div>
  );
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
      {items.map(([k, v]) => <div key={k} className="contents"><dt className="text-zinc-600">{k}</dt><dd className="font-medium text-zinc-900">{v}</dd></div>)}
    </dl>
  );
}

/** What the owner is approving, rendered from the hashed payload, before they tap. */
function ActionBody({ action, snap, result }: { action: AgentAction; snap: Snapshot; result: Result | null }) {
  const p = action.payload;
  if (action.type === "send_payment_reminder") {
    const hi = str(p.messageHi);
    const en = str(p.message);
    const fallback = !hi && !en ? str(result?.text) : "";
    return (
      <>
        <Facts items={[
          ["To", str(p.buyer) || "Buyer"],
          ["Invoice", str(p.invoiceNo) || "—"],
          ["Amount", inr(num(p.amount))],
          ["Was due", `${fmtDate(str(p.dueDate))}${num(p.overdueDays) != null ? ` · ${p.overdueDays} days late` : ""}`],
          ["Interest so far", inr(num(p.interest))],
        ]} />
        <figure className="mt-2 rounded-xl border-l-4 border-emerald-600 bg-emerald-50 p-3 text-sm text-emerald-950">
          <figcaption className="mb-1 text-xs font-medium text-emerald-800">WhatsApp message you will send</figcaption>
          {hi && <p lang="hi" className="whitespace-pre-wrap">{hi}</p>}
          {en && <p className={`whitespace-pre-wrap ${hi ? "mt-2" : ""}`}>{en}</p>}
          {fallback && <p className="whitespace-pre-wrap">{fallback}</p>}
          {!hi && !en && !fallback && <p className="text-xs text-emerald-900/80">The message text is prepared when you approve; you see it before anything opens.</p>}
        </figure>
      </>
    );
  }
  if (action.type === "file_gstr3b") return <Gstr3bTable p={p} />;
  // share_with_ca
  const rows = Array.isArray(p.rows) ? (p.rows as unknown[]).length - 1 : snap.workspace.entries.filter((e) => e.invoiceDate?.startsWith(str(p.period))).length;
  const mismatches = Array.isArray(p.mismatches) ? p.mismatches.length : 0;
  const g = (p.gstr3b ?? {}) as Record<string, unknown>;
  return (
    <Facts items={[
      ["Period", fmtPeriod(str(p.period))],
      ["Pack", `${Math.max(0, rows)} bills · ${mismatches} GSTR-2B mismatch${mismatches === 1 ? "" : "es"} · CSV`],
      ["GST working", num(g.total_cash) != null ? `${inr(num(g.total_cash))} cash to pay` : "included"],
    ]} />
  );
}

function Gstr3bTable({ p }: { p: Record<string, unknown> }) {
  type H = Partial<TaxHeads> & { taxable_value?: number };
  const sales = (p.table_3_1_a ?? {}) as H;
  const itc = (p.table_4_a_5_itc_claimed ?? {}) as H;
  const paid = (p.paid_through_itc ?? {}) as H;
  const cash = (p.tax_payable_in_cash ?? {}) as H;
  const heads = (["igst", "cgst", "sgst", "cess"] as const).filter((h) => h !== "cess" || (sales.cess ?? 0) + (itc.cess ?? 0) > 0);
  const held = num(p.itc_held_back);
  const recover = num(p.itc_to_recover);
  const blocked = num(p.itc_blocked);
  return (
    <div className="mt-2">
      <div className="grid grid-cols-2 gap-2">
        <Mini label="Cash to pay" value={inr(num(p.total_cash))} strong />
        <Mini label="ITC claimed" value={inr(sumHeads(itc))} />
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="text-zinc-600"><tr><th className="text-left">Head</th><th>Tax on sales</th><th>ITC claimed</th><th>Paid from ITC</th><th>Cash</th></tr></thead>
          <tbody>
            {heads.map((h) => (
              <tr key={h} className="border-t border-zinc-100"><td className="py-1 text-left font-medium uppercase">{h}</td><td>{inr(sales[h] ?? 0)}</td><td>{inr(itc[h] ?? 0)}</td><td>{inr(paid[h] ?? 0)}</td><td>{inr(cash[h] ?? 0)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-zinc-700">
        Taxable sales (3.1a) {inr(num(sales.taxable_value))}
        {held != null && held > 0 && <> · ITC held back {inr(held)}{recover != null && blocked != null ? ` (${inr(recover)} to recover · ${inr(blocked)} blocked)` : ""}</>}
      </p>
    </div>
  );
}

function ActionResult({ result, action }: { result: Result; action: AgentAction }) {
  return (
    <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950">
      {result.note && <p>{String(result.note)}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {result.kind === "gstr3b_ready" && <Button tone="ghost" onClick={() => download(`gstr3b-${str(action.payload.period)}.json`, JSON.stringify(result.figures, null, 2))}>Download return figures</Button>}
        {result.kind === "ca_pack" && <Button tone="ghost" onClick={() => download(`books-${str(action.payload.period)}.csv`, str(result.csv), "text/csv")}>Download CSV for CA</Button>}
        {result.kind === "reminder_ready" && <a className={linkButton()} href={str(result.whatsappLink)} target="_blank" rel="noreferrer">Open in WhatsApp</a>}
      </div>
    </div>
  );
}
