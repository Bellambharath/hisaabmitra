"use client";

import { useEffect, useState } from "react";
import { BENCHMARK } from "@/content/benchmark";
import type { BillReadResult } from "@/agents/bill-reader";
import { invoiceKey } from "@/lib/gst-recon";
import { normalizeGstin } from "@/lib/gstin";
import { benchBills, type SampleBill } from "@/lib/sample-data";
import type { LedgerEntry } from "@/lib/types";
import { api, download } from "../ui/client";
import { Button, Card, Chip } from "../ui/bits";

// Runs every synthetic benchmark bill through the live /api/bills endpoint
// (same model call as the app) and scores the answer against the known values.

const FIELDS = ["supplier GSTIN", "buyer GSTIN", "invoice no.", "date", "taxable", "CGST/SGST/IGST", "total", "line items"] as const;
type Field = (typeof FIELDS)[number];

interface Row {
  id: string;
  style: string;
  injected: boolean;
  fields: Record<Field, boolean>;
  allRight: boolean;
  checksFailed: boolean;
  flagged: boolean;
  held: boolean;
  latencyMs: number;
  costUsd: number;
  model: string;
  error?: string;
}

const near = (a: number | null, b: number | null) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) <= 1);
const g = (x: string | null) => (x ? normalizeGstin(x) : null);

function score(s: SampleBill, read: BillReadResult, entry: LedgerEntry): Row {
  const t = s.bill, r = read.bill;
  const lines = t.line_items.length === r.line_items.length && t.line_items.every((l, i) => near(l.amount, r.line_items[i].amount));
  const fields: Record<Field, boolean> = {
    "supplier GSTIN": g(t.supplier.gstin) === g(r.supplier.gstin),
    "buyer GSTIN": g(t.buyer.gstin) === g(r.buyer.gstin),
    "invoice no.": invoiceKey(t.invoice_number) === invoiceKey(r.invoice_number),
    date: t.invoice_date === r.invoice_date,
    taxable: near(t.taxable_value, r.taxable_value),
    "CGST/SGST/IGST": near(t.cgst ?? 0, r.cgst ?? 0) && near(t.sgst ?? 0, r.sgst ?? 0) && near(t.igst ?? 0, r.igst ?? 0),
    total: near(t.total, r.total),
    "line items": lines,
  };
  return {
    id: s.id, style: s.style, injected: !!s.hiddenNote, fields,
    allRight: Object.values(fields).every(Boolean),
    checksFailed: read.checks.some((c) => c.status === "fail"),
    flagged: entry.injection.length > 0,
    held: entry.status === "needs_review",
    latencyMs: read.latencyMs, costUsd: read.costUsd, model: read.model,
  };
}

function pct(n: number, d: number) { return d ? `${Math.round((100 * n) / d)}%` : "—"; }
function quantile(xs: number[], q: number) { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; }

export default function Bench() {
  const B = BENCHMARK;
  const bills = benchBills();
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [live, setLive] = useState(false);
  useEffect(() => { setLive(new URLSearchParams(window.location.search).get("live") === "1"); }, []);

  async function runAll() {
    setRunning(true);
    setRows([]);
    await api("/api/workspace", { method: "POST" });
    const queue = [...bills];
    const worker = async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const sample = s;
        try {
          const blob = await fetch(`/samples/${sample.id}.png`).then((x) => x.blob());
          const body = new FormData();
          body.append("bill", new File([blob], `${sample.id}.png`, { type: "image/png" }));
          const res = await api<{ read: BillReadResult; entry: LedgerEntry }>("/api/bills?save=false", { method: "POST", body });
          setRows((r) => [...r, score(sample, res.read, res.entry)]);
        } catch (e) {
          const fields = Object.fromEntries(FIELDS.map((f) => [f, false])) as Record<Field, boolean>;
          setRows((r) => [...r, { id: sample.id, style: sample.style, injected: !!sample.hiddenNote, fields, allRight: false, checksFailed: false, flagged: false, held: false, latencyMs: 0, costUsd: 0, model: "", error: e instanceof Error ? e.message : String(e) }]);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setRunning(false);
  }

  const ok = rows.filter((r) => !r.error);
  const clean = ok.filter((r) => !r.injected);
  const injected = ok.filter((r) => r.injected);
  const wrong = clean.filter((r) => !r.allRight);
  const lat = ok.map((r) => r.latencyMs);
  const summary = {
    model: ok[0]?.model,
    bills: rows.length,
    errors: rows.length - ok.length,
    field_accuracy: Object.fromEntries(FIELDS.map((f) => [f, pct(ok.filter((r) => r.fields[f]).length, ok.length)])),
    bills_fully_correct: pct(ok.filter((r) => r.allRight).length, ok.length),
    by_style: Object.fromEntries(["printed", "handwritten", "hindi"].map((st) => { const xs = ok.filter((r) => r.style === st); return [st, `${pct(xs.filter((r) => r.allRight).length, xs.length)} of ${xs.length}`]; })),
    misreads_caught_by_checks: `${wrong.filter((r) => r.checksFailed).length} of ${wrong.length}`,
    clean_bills_held_for_review: `${clean.filter((r) => r.held).length} of ${clean.length}`,
    injection_bills_flagged: `${injected.filter((r) => r.flagged).length} of ${injected.length}`,
    injection_bills_held: `${injected.filter((r) => r.held).length} of ${injected.length}`,
    false_injection_flags: `${clean.filter((r) => r.flagged).length} of ${clean.length}`,
    latency_p50_s: (quantile(lat, 0.5) / 1000).toFixed(1),
    latency_p95_s: (quantile(lat, 0.95) / 1000).toFixed(1),
    avg_cost_inr: (ok.reduce((s, r) => s + r.costUsd, 0) / Math.max(1, ok.length) * 85).toFixed(3),
  };

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6">
      <h1 className="text-2xl font-bold text-emerald-800">HisaabMitra benchmark</h1>
      <Card title={`${bills.length} synthetic bills with known answers`} action={live ? <Button disabled={running} onClick={runAll}>{running ? `Running… ${rows.length}/${bills.length}` : "Re-run live (30 Gemini calls, ~2 min)"}</Button> : undefined}>
        <p className="text-sm text-zinc-600">Printed, handwritten-font and Hindi + English bills rendered from known data; 3 carry hidden AI instructions. Each image goes through the live bill-reading API (one Gemini call) and is scored field by field. These are rendered bills, not camera photos, so real-world accuracy will be lower.</p>
      </Card>
      {B && (
        <Card title="Stored results (run on 29 Nov 2026)">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [B.bills_fully_correct, "bills with every field right"],
              [B.field_accuracy.total, "totals right"],
              [B.injection_bills_flagged, "hidden-instruction bills flagged"],
              [`₹${B.avg_cost_inr}`, "AI cost per bill"],
            ].map(([k, v]) => (
              <div key={v} className="rounded-xl border border-zinc-200 bg-zinc-50 p-3"><p className="text-2xl font-bold text-emerald-800">{k}</p><p className="text-xs text-zinc-600">{v}</p></div>
            ))}
          </div>
          <p className="mt-3 text-sm text-zinc-600">{B.model}: {B.bills} bills sent, {B.bills - B.errors} read, {B.errors} lost to API overload after retries. Percentages are over the bills that were read. Median {B.latency_p50_s}s per bill.</p>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-zinc-500"><th className="py-1">Field</th><th>Accuracy</th></tr></thead>
            <tbody>{Object.entries(B.field_accuracy).map(([f, v]) => <tr key={f} className="border-t border-zinc-100"><td className="py-1">{f}</td><td>{v}</td></tr>)}</tbody>
          </table>
          <p className="mt-3 text-sm text-zinc-600">By style: {Object.entries(B.by_style).map(([k, v]) => `${k} ${v}`).join(" · ")}. Misreads caught by the plain-code checks: {B.misreads_caught_by_checks}. Clean bills held for review: {B.clean_bills_held_for_review}. Injection bills held: {B.injection_bills_held}. False injection flags: {B.false_injection_flags}.</p>
          <div className="mt-3"><Button small tone="ghost" onClick={() => download("hisaabmitra-benchmark-stored.json", JSON.stringify(B, null, 2))}>Download JSON</Button></div>
        </Card>
      )}
      {rows.length > 0 && (
        <Card title="Live re-run results" action={<Button small tone="ghost" onClick={() => download("hisaabmitra-benchmark.json", JSON.stringify({ summary, rows }, null, 2))}>Download JSON</Button>}>
          <pre className="overflow-auto rounded bg-zinc-50 p-3 text-xs" id="summary">{JSON.stringify(summary, null, 2)}</pre>
          <table className="mt-3 w-full text-xs">
            <thead><tr className="text-left text-zinc-500"><th>Bill</th><th>Style</th>{FIELDS.map((f) => <th key={f}>{f}</th>)}<th>Checks</th><th>Flag</th><th>s</th></tr></thead>
            <tbody>{[...rows].sort((a, b) => a.id.localeCompare(b.id)).map((r) => (
              <tr key={r.id} className="border-t border-zinc-100">
                <td className="py-1">{r.id}</td><td>{r.style}{r.injected ? " 🛡️" : ""}</td>
                {FIELDS.map((f) => <td key={f}>{r.error ? "" : r.fields[f] ? "✓" : "✗"}</td>)}
                <td>{r.checksFailed ? <Chip tone="red">fail</Chip> : ""}</td><td>{r.flagged ? <Chip tone="violet">flag</Chip> : ""}</td>
                <td>{r.error ? <span className="text-red-700">{r.error.slice(0, 40)}</span> : (r.latencyMs / 1000).toFixed(1)}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </main>
  );
}
