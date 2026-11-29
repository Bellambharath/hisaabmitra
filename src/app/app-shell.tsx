"use client";

import { useState } from "react";
import { inr, useWorkspace } from "./ui/client";
import { Button, Chip, Stat } from "./ui/bits";
import { AddBill, ApprovalsPanel, BillsPanel, GstPanel, PaymentsPanel } from "./ui/panels";

const TABS = ["Add bill", "GST check", "Payments", "Approvals", "Bills"] as const;
type Tab = (typeof TABS)[number];

export function AppShell() {
  const { snap, runtime, error, busy, run, reset, setError } = useWorkspace();
  const [tab, setTab] = useState<Tab>("GST check");

  if (!snap) {
    return <div className="py-20 text-center text-zinc-500">{error ? <span className="text-red-700">{error}</span> : "Opening your books…"}</div>;
  }
  const { workspace: ws, analysis: a } = snap;
  const pending = ws.actions.filter((x) => x.status === "pending").length;
  const review = ws.entries.filter((e) => e.status === "needs_review").length;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-emerald-800">HisaabMitra <span className="text-base font-normal text-zinc-500">हिसाब मित्र</span></h1>
          <p className="text-sm text-zinc-600">{ws.business.name} · {ws.business.city} · {ws.business.udyamCategory} enterprise · GSTIN {ws.business.gstin}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {ws.business.sample && <Chip tone="amber">Demo business · synthetic data</Chip>}
            {runtime && <Chip>{runtime.store === "supabase" ? "Saved in Supabase" : "Saved in memory"}</Chip>}
            {runtime && <Chip>{runtime.model === "none" ? "AI reading off" : `Gemini via ${runtime.model}`}</Chip>}
          </div>
        </div>
        <Button small tone="ghost" disabled={busy} onClick={reset}>Start over</Button>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={`GST to pay in cash · ${a.period}`} value={inr(a.gst.netCash)} hint={a.gst.blockers.length ? "not ready to file" : "ready to file"} tone={a.gst.blockers.length ? "amber" : "green"} />
        <Stat label="ITC held back" value={inr(a.gst.recon.itcAtRisk)} hint={`${a.gst.recon.counts.value_mismatch + a.gst.recon.counts.missing_in_2b + a.gst.recon.counts.missing_in_books} mismatches`} tone={a.gst.recon.itcAtRisk > 0 ? "red" : "green"} />
        <Stat label="Overdue to you (MSME rule)" value={inr(a.payments.overdueReceivable)} hint={`+ ${inr(a.payments.interestDueToYou)} interest`} tone={a.payments.overdueReceivable > 0 ? "red" : "green"} />
        <Stat label="Waiting for you" value={`${pending} approval${pending === 1 ? "" : "s"}`} hint={`${review} bill${review === 1 ? "" : "s"} to review`} tone={pending || review ? "violet" : "green"} />
      </div>

      <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-zinc-100 p-1">
        {TABS.map((t) => (
          <button key={t} type="button" onClick={() => { setTab(t); setError(null); }}
            className={`flex-1 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium ${tab === t ? "bg-white text-emerald-800 shadow-sm" : "text-zinc-600"}`}>
            {t}{t === "Approvals" && pending ? ` (${pending})` : ""}
          </button>
        ))}
      </nav>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {tab === "Add bill" && <AddBill run={run} busy={busy} />}
      {tab === "GST check" && <GstPanel snap={snap} run={run} busy={busy} />}
      {tab === "Payments" && <PaymentsPanel snap={snap} />}
      {tab === "Approvals" && <ApprovalsPanel snap={snap} run={run} busy={busy} />}
      {tab === "Bills" && <BillsPanel snap={snap} run={run} busy={busy} />}

      <footer className="pt-6 text-center text-xs text-zinc-400">
        Built for Build 2036 · Gemini reads bills, plain code does the GST maths · nothing is filed or sent without your approval
      </footer>
    </div>
  );
}
