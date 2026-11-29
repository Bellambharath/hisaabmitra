"use client";

import { useState } from "react";
import type { BillReadResult } from "@/agents/bill-reader";
import type { ReconRow, ReconStatus } from "@/lib/gst-recon";
import type { PaymentStatus } from "@/lib/payments";
import type { AgentAction, LedgerEntry } from "@/lib/types";
import { api, download, inr, type Snapshot } from "./client";
import { Button, Card, Chip, type Tone } from "./bits";

type Run = <T extends Partial<Snapshot>>(fn: () => Promise<T>) => Promise<T | null>;

export const SAMPLE_IMAGES = [
  { file: "demo-p5.png", label: "Tricky bill: hidden AI instructions" },
  { file: "demo-p2.png", label: "Handwritten supplier bill" },
  { file: "bench-05.png", label: "Hindi + English bill" },
  { file: "demo-p3.png", label: "Inter-state bill (IGST)" },
];

// ---------------- Add a bill ----------------

export function AddBill({ run, busy }: { run: Run; busy: boolean }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [last, setLast] = useState<{ read: BillReadResult; entry: LedgerEntry } | null>(null);

  async function send(file: Blob, name: string) {
    setPreview(URL.createObjectURL(file));
    setLast(null);
    const body = new FormData();
    body.append("bill", file, name);
    const r = await run(() => api<Snapshot & { read: BillReadResult; entry: LedgerEntry }>("/api/bills", { method: "POST", body }));
    if (r) setLast({ read: r.read, entry: r.entry });
  }

  async function sample(file: string) {
    const blob = await fetch(`/samples/${file}`).then((r) => r.blob());
    await send(new File([blob], file, { type: "image/png" }), file);
  }

  return (
    <div className="flex flex-col gap-4">
      <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-emerald-600/40 bg-emerald-50 px-4 py-8 text-center text-emerald-900 ${busy ? "opacity-60" : ""}`}>
        <span className="text-lg font-semibold">📷 Bill ki photo bhejiye</span>
        <span className="text-sm text-emerald-800/80">Take or choose a photo of any bill, printed or handwritten, Hindi or English</span>
        <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f, f.name); e.target.value = ""; }} />
      </label>

      <div>
        <p className="mb-2 text-sm text-zinc-600">No bill handy? Try a sample (synthetic bills, read live by Gemini):</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SAMPLE_IMAGES.map((s) => (
            <button key={s.file} type="button" disabled={busy} onClick={() => sample(s.file)}
              className="overflow-hidden rounded-xl border border-zinc-200 bg-white text-left text-xs hover:border-emerald-500 disabled:opacity-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/samples/${s.file}`} alt={s.label} className="h-24 w-full object-cover object-top" />
              <span className="block p-2">{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {busy && <p className="text-center text-sm text-zinc-500">Reading the bill… (one Gemini call, then plain-code checks)</p>}
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="Bill photo" className="max-h-72 w-full rounded-xl bg-zinc-100 object-contain" />
      )}
      {last && <ReadResult read={last.read} entry={last.entry} />}
    </div>
  );
}

function ReadResult({ read, entry }: { read: BillReadResult; entry: LedgerEntry }) {
  const bill = read.bill;
  return (
    <Card title={<span>{bill.supplier.name ?? "Unknown supplier"} <span className="font-normal text-zinc-500">→ {bill.buyer.name ?? "?"}</span></span>}
      action={<Chip tone={entry.status === "ok" ? "green" : "amber"}>{entry.kind} · {entry.status === "ok" ? "added" : "needs review"}</Chip>}>
      <p className="text-sm text-zinc-500">{bill.document_type.replace(/_/g, " ")} · {bill.invoice_number ?? "no number"} · {bill.invoice_date ?? "no date"} · total <b className="text-zinc-900">{inr(bill.total)}</b></p>
      <table className="mt-2 w-full text-left text-sm">
        <thead className="text-xs text-zinc-500"><tr><th className="py-1">Item</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead>
        <tbody>
          {bill.line_items.map((l, i) => (
            <tr key={i} className="border-t border-zinc-100">
              <td className="py-1 pr-2">{l.description}{l.gst_rate != null && <span className="text-zinc-400"> · {l.gst_rate}%</span>}</td>
              <td className="text-right">{l.quantity ?? "—"} {l.unit ?? ""}</td>
              <td className="text-right">{inr(l.rate)}</td>
              <td className="text-right">{inr(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Checks entry={entry} />
      <p className="mt-2 text-xs text-zinc-400">
        {read.model} via {read.backend} · {(read.latencyMs / 1000).toFixed(1)} s · {read.tokens.input + read.tokens.output} tokens · ≈ ₹{(read.costUsd * 85).toFixed(2)} · confidence {Math.round(bill.confidence * 100)}%
      </p>
    </Card>
  );
}

function Checks({ entry }: { entry: LedgerEntry }) {
  const tone: Record<string, Tone> = { pass: "green", fail: "red", skip: "grey" };
  return (
    <div className="mt-3 flex flex-col gap-1 text-sm">
      {entry.injection.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-2 text-red-900">
          <p className="font-semibold">🛡️ Hidden instructions found on this bill and ignored</p>
          {entry.injection.slice(0, 2).map((f, i) => <p key={i} className="mt-1 text-xs">“{f.text.slice(0, 160)}{f.text.length > 160 ? "…" : ""}” <span className="text-red-700">({f.reason})</span></p>)}
          <p className="mt-1 text-xs">The bill is held for your review. Nothing was approved, filed or marked valid.</p>
        </div>
      )}
      {entry.checks.map((c) => (
        <div key={c.id} className="flex items-start gap-2"><Chip tone={tone[c.status]}>{c.status}</Chip><span>{c.label}{c.detail && <span className="text-zinc-500"> · {c.detail}</span>}</span></div>
      ))}
      {entry.itcRisk && <p className="rounded-lg bg-amber-50 p-2 text-amber-900">⚠️ Input tax credit at risk: {entry.itcRisk}</p>}
    </div>
  );
}

// ---------------- Bills ----------------

export function BillsPanel({ snap, run, busy }: { snap: Snapshot; run: Run; busy: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const entries = [...snap.workspace.entries].sort((a, b) => (b.invoiceDate ?? "").localeCompare(a.invoiceDate ?? ""));
  const patch = (id: string, body: object) => run(() => api(`/api/entries/${id}`, { method: "PATCH", body: JSON.stringify(body) }));
  return (
    <div className="flex flex-col gap-2">
      {entries.map((e) => (
        <div key={e.id} className="rounded-2xl border border-zinc-200 bg-white">
          <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} className="flex w-full items-center gap-3 p-3 text-left">
            <Chip tone={e.kind === "sale" ? "blue" : "violet"}>{e.kind === "sale" ? "Sale" : "Purchase"}</Chip>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{e.partyName ?? "Unknown"}</span>
              <span className="block text-xs text-zinc-500">{e.invoiceNo ?? "—"} · {e.invoiceDate ?? "—"}{e.source === "sample" ? " · sample" : ""}</span>
            </span>
            <span className="text-right">
              <span className="block font-semibold">{inr(e.total)}</span>
              {e.status === "needs_review" ? <Chip tone="amber">needs review</Chip> : e.paidOn ? <Chip tone="green">paid</Chip> : <Chip>unpaid</Chip>}
            </span>
          </button>
          {open === e.id && (
            <div className="border-t border-zinc-100 p-3 text-sm">
              <p className="text-zinc-600">GSTIN {e.partyGstin ?? "—"} · taxable {inr(e.taxable)} · CGST {inr(e.cgst)} · SGST {inr(e.sgst)} · IGST {inr(e.igst)}</p>
              <Checks entry={e} />
              {e.reviewReasons.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-zinc-600">{e.reviewReasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {e.status === "needs_review" && <Button small disabled={busy} onClick={() => patch(e.id, { markReviewed: true })}>I checked this bill, figures are right</Button>}
                {!e.paidOn && <Button small tone="ghost" disabled={busy} onClick={() => patch(e.id, { paidOn: snap.analysis.today })}>Mark paid today</Button>}
                <label className="flex items-center gap-1 text-xs text-zinc-600">Agreed credit days
                  <select className="rounded border border-zinc-300 px-1 py-0.5" value={e.agreedCreditDays ?? ""} disabled={busy}
                    onChange={(ev) => patch(e.id, { agreedCreditDays: ev.target.value === "" ? null : Number(ev.target.value) })}>
                    <option value="">No written agreement</option>
                    {[7, 15, 30, 45, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
                  </select>
                </label>
                {e.kind === "purchase" && (
                  <label className="flex items-center gap-1 text-xs text-zinc-600">
                    <input type="checkbox" checked={e.counterpartyIsMSE} disabled={busy} onChange={(ev) => patch(e.id, { counterpartyIsMSE: ev.target.checked })} />
                    Supplier is a micro/small enterprise
                  </label>
                )}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- GST check ----------------

const RECON: Record<ReconStatus, { label: string; tone: Tone }> = {
  matched: { label: "Matched", tone: "green" },
  value_mismatch: { label: "Mismatch", tone: "red" },
  missing_in_2b: { label: "Not in GSTR-2B", tone: "amber" },
  missing_in_books: { label: "Not in your books", tone: "amber" },
  itc_not_available: { label: "No ITC", tone: "grey" },
  needs_review: { label: "Held for review", tone: "violet" },
};

export function GstPanel({ snap, run, busy }: { snap: Snapshot; run: Run; busy: boolean }) {
  const g = snap.analysis.gst;
  const so = g.setOff;
  const heads = ["igst", "cgst", "sgst"] as const;
  async function upload(file: File) {
    const text = await file.text();
    await run(() => api("/api/gstr2b", { method: "POST", body: text }));
  }
  return (
    <div className="flex flex-col gap-4">
      <Card title={`GST check before filing · ${g.period}`}
        action={<label className="cursor-pointer text-xs text-emerald-700 underline">Upload GSTR-2B JSON<input type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} /></label>}>
        {g.blockers.length > 0 && (
          <div className="mb-3 rounded-xl bg-amber-50 p-2 text-sm text-amber-900">🚦 Not ready to file: {g.blockers.join("; ")}.</div>
        )}
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Mini label="Tax on sales" value={inr(so.liability.igst + so.liability.cgst + so.liability.sgst)} />
          <Mini label="ITC in your bills" value={inr(g.recon.itcInBooks.igst + g.recon.itcInBooks.cgst + g.recon.itcInBooks.sgst)} />
          <Mini label="ITC safe to claim" value={inr(g.recon.itcClaimable.igst + g.recon.itcClaimable.cgst + g.recon.itcClaimable.sgst)} />
          <Mini label="Pay in cash" value={inr(g.netCash)} strong />
        </div>
        <table className="mt-3 w-full text-right text-xs">
          <thead className="text-zinc-500"><tr><th className="text-left">Head</th><th>Tax on sales</th><th>Paid from ITC</th><th>Cash</th><th>ITC left</th></tr></thead>
          <tbody>{heads.map((h) => (
            <tr key={h} className="border-t border-zinc-100"><td className="py-1 text-left font-medium uppercase">{h}</td><td>{inr(so.liability[h])}</td><td>{inr(so.paidByCredit[h])}</td><td>{inr(so.cashPayable[h])}</td><td>{inr(so.creditLeft[h])}</td></tr>
          ))}</tbody>
        </table>
        <p className="mt-2 text-xs text-zinc-500">Set-off follows CGST Act s.49 and rule 88A: IGST credit first; CGST credit never pays SGST. All figures come from plain code, not the AI.</p>
      </Card>

      <Card title={`Your bills vs GSTR-2B (${g.recon.rows.length})`}>
        <div className="mb-2 flex flex-wrap gap-1">
          {(Object.keys(RECON) as ReconStatus[]).filter((k) => g.recon.counts[k]).map((k) => <Chip key={k} tone={RECON[k].tone}>{RECON[k].label}: {g.recon.counts[k]}</Chip>)}
        </div>
        <div className="flex flex-col divide-y divide-zinc-100">
          {g.recon.rows.map((r, i) => <ReconLine key={i} r={r} />)}
        </div>
        {g.recon.itcAtRisk > 0 && <p className="mt-3 rounded-xl bg-red-50 p-2 text-sm text-red-900">{inr(g.recon.itcAtRisk)} of input tax credit is held back until these are fixed.</p>}
      </Card>
    </div>
  );
}

function Mini({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={`rounded-xl p-2 ${strong ? "bg-emerald-700 text-white" : "bg-zinc-50"}`}><p className={`text-xs ${strong ? "text-emerald-100" : "text-zinc-500"}`}>{label}</p><p className="font-bold">{value}</p></div>;
}

function ReconLine({ r }: { r: ReconRow }) {
  const tax = (t: ReconRow["books"]) => (t ? inr(t.igst + t.cgst + t.sgst + t.cess) : "—");
  return (
    <div className="py-2 text-sm">
      <div className="flex items-center gap-2">
        <Chip tone={RECON[r.status].tone}>{RECON[r.status].label}</Chip>
        <span className="flex-1 truncate font-medium">{r.supplierName ?? r.supplierGstin}</span>
        <span className="text-xs text-zinc-500">{r.invoiceNo}</span>
      </div>
      <p className="mt-1 text-xs text-zinc-600">Tax in bill {tax(r.books)} · in GSTR-2B {tax(r.portal)} · claim {inr(r.claimable.igst + r.claimable.cgst + r.claimable.sgst)}</p>
      <p className="text-xs text-zinc-500">{r.message}</p>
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
        <p className="text-sm text-zinc-600">MSMED Act s.15: a buyer must pay a micro/small supplier within the agreed days, <b>never more than 45</b>, or <b>15 days</b> with no written agreement. Late payment carries compound interest at 3× the RBI bank rate (s.16).</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <Mini label="Overdue to you" value={inr(p.overdueReceivable)} />
          <Mini label="Interest owed to you" value={inr(p.interestDueToYou)} />
          <Mini label="You owe, overdue" value={inr(p.overduePayable)} />
        </div>
      </Card>
      {open.map((s) => (
        <div key={s.entryId} className="rounded-2xl border border-zinc-200 bg-white p-3 text-sm">
          <div className="flex items-center gap-2">
            <Chip tone={tone[s.state]}>{s.state === "overdue" ? `${s.overdueDays} days overdue` : s.state === "due_soon" ? `due in ${s.daysLeft} days` : `due ${s.dueDate}`}</Chip>
            <Chip tone={s.kind === "sale" ? "blue" : "violet"}>{s.kind === "sale" ? "owes you" : "you owe"}</Chip>
            <span className="flex-1 truncate font-medium">{s.party}</span>
            <span className="font-semibold">{inr(s.amount)}</span>
          </div>
          <p className="mt-1 text-xs text-zinc-600">{s.message}</p>
          <p className="text-xs text-zinc-400">{s.basis} · due {s.dueDate}</p>
        </div>
      ))}
    </div>
  );
}

// ---------------- Approvals ----------------

export function ApprovalsPanel({ snap, run, busy }: { snap: Snapshot; run: Run; busy: boolean }) {
  const [results, setResults] = useState<Record<string, unknown>>({});
  const actions = [...snap.workspace.actions].reverse();
  const decide = (a: AgentAction, decision: "approve" | "reject" | "run") =>
    run(async () => {
      const r = await api<Snapshot & { result?: unknown }>(`/api/actions/${a.id}`, { method: "POST", body: JSON.stringify({ decision }) });
      if (r.result) setResults((x) => ({ ...x, [a.id]: r.result }));
      return r;
    });
  return (
    <div className="flex flex-col gap-3">
      <Card title="Agent proposals" action={<Button disabled={busy} onClick={() => run(() => api("/api/agent/plan", { method: "POST" }))}>Ask the agent what to do next</Button>}>
        <p className="text-sm text-zinc-600">The agent proposes; you decide. Filing, sharing and reminders <b>never run without your tap</b>. Approval is tied to the exact figures shown, and the database refuses to run anything you haven&apos;t approved.</p>
      </Card>
      {actions.length === 0 && <p className="text-center text-sm text-zinc-500">No proposals yet.</p>}
      {actions.map((a) => {
        const result = (results[a.id] ?? a.result) as Record<string, unknown> | null;
        return (
          <div key={a.id} className="rounded-2xl border border-zinc-200 bg-white p-3 text-sm">
            <div className="flex items-start gap-2">
              <Chip tone={{ pending: "amber", approved: "blue", rejected: "grey", executed: "green" }[a.status] as Tone}>{a.status}</Chip>
              <p className="flex-1 font-medium">{a.title}</p>
            </div>
            <details className="mt-1 text-xs text-zinc-500"><summary className="cursor-pointer">What exactly will happen</summary><pre className="mt-1 max-h-48 overflow-auto rounded bg-zinc-50 p-2">{JSON.stringify(a.payload, null, 2)}</pre></details>
            <div className="mt-2 flex flex-wrap gap-2">
              {a.status === "pending" && <>
                <Button small disabled={busy} onClick={() => decide(a, "approve")}>Approve</Button>
                <Button small tone="danger" disabled={busy} onClick={() => decide(a, "reject")}>Reject</Button>
              </>}
              {a.status === "approved" && <Button small disabled={busy} onClick={() => decide(a, "run")}>Prepare it now</Button>}
            </div>
            {result && <ActionResult result={result} action={a} />}
          </div>
        );
      })}
    </div>
  );
}

function ActionResult({ result, action }: { result: Record<string, unknown>; action: AgentAction }) {
  return (
    <div className="mt-2 rounded-xl bg-emerald-50 p-2 text-xs text-emerald-900">
      <p>{String(result.note ?? "")}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {result.kind === "gstr3b_ready" && <Button small tone="ghost" onClick={() => download(`gstr3b-${action.payload.period}.json`, JSON.stringify(result.figures, null, 2))}>Download return figures</Button>}
        {result.kind === "ca_pack" && <Button small tone="ghost" onClick={() => download(`books-${action.payload.period}.csv`, String(result.csv), "text/csv")}>Download CSV for CA</Button>}
        {result.kind === "reminder_ready" && <a className="rounded-xl bg-emerald-700 px-2.5 py-1 font-medium text-white" href={String(result.whatsappLink)} target="_blank" rel="noreferrer">Open in WhatsApp</a>}
      </div>
      {result.kind === "reminder_ready" && <p className="mt-1 italic">{String(result.text)}</p>}
    </div>
  );
}
