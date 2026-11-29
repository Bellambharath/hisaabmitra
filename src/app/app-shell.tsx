"use client";

import { useState } from "react";
import { fmtDate, fmtPeriod } from "@/lib/dates";
import { inr, storageGet, storageSet, useWorkspace } from "./ui/client";
import { Button, Chip, Hi, Stat } from "./ui/bits";
import { AddBill, ApprovalsPanel, BillsPanel, GstPanel, PaymentsPanel } from "./ui/panels";

const TABS = ["Add bill", "GST check", "Payments", "Approvals", "Bills"] as const;
export type Tab = (typeof TABS)[number];
const TAB_HI: Record<Tab, string> = { "Add bill": "बिल जोड़ें", "GST check": "GST जाँच", Payments: "भुगतान", Approvals: "मंज़ूरी", Bills: "बिल" };

const GUIDE_KEY = "hisaabmitra.guide";
const GUIDE: { tab: Tab; text: string }[] = [
  { tab: "Add bill", text: "Add bill → “Tricky bill”: watch the shield." },
  { tab: "Bills", text: "Bills → Quick Supplies Co → “Not a genuine bill”." },
  { tab: "Approvals", text: "Approvals → Ask the agent → read the Hindi reminder → Approve & prepare." },
  { tab: "GST check", text: "GST check → ready to file: ₹12,554 cash." },
  { tab: "Add bill", text: "Optional: “Bill missing from your books” → watch a GSTR-2B row turn green." },
];

export function AppShell() {
  const { snap, runtime, error, busy, run, reset, retry, setError } = useWorkspace();
  const [tab, setTab] = useState<Tab>("Add bill");
  // The guide only renders once the books are loaded (client side), so reading storage here is safe.
  const [guideOpen, setGuideOpen] = useState(() => typeof window === "undefined" || storageGet(GUIDE_KEY) !== "hidden");
  const toggleGuide = (open: boolean) => {
    setGuideOpen(open);
    storageSet(GUIDE_KEY, open ? null : "hidden");
  };
  const goTo = (t: Tab) => {
    setTab(t);
    setError(null);
  };
  const startOver = () => {
    if (window.confirm("Start over with a fresh copy of the demo books? Your changes here will be lost.")) {
      setTab("Add bill");
      reset();
    }
  };

  if (!snap) {
    return error ? (
      <div role="alert" className="mx-auto mt-16 max-w-md rounded-2xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-900">
        <p className="font-semibold">Could not open your books</p>
        <p className="mt-1">{error}</p>
        <Button className="mt-3" disabled={busy} onClick={retry}>Try again</Button>
      </div>
    ) : <LoadingSkeleton />;
  }

  const { workspace: ws, analysis: a } = snap;
  const pending = ws.actions.filter((x) => x.status === "pending").length;
  const review = ws.entries.filter((e) => e.status === "needs_review").length;
  const recon = a.gst.recon;
  const ready = a.gst.blockers.length === 0;
  const split = recon.itcRecoverable != null && recon.itcBlocked != null;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-emerald-800">HisaabMitra <span lang="hi" className="text-base font-normal text-zinc-600">हिसाब मित्र</span></h1>
            <p className="text-sm font-medium text-zinc-800">{ws.business.name} · {ws.business.sector}</p>
            <p className="text-xs text-zinc-600">{ws.business.city} · {ws.business.udyamCategory} enterprise · <span className="whitespace-nowrap">GSTIN {ws.business.gstin}</span></p>
          </div>
          <Button tone="ghost" disabled={busy} onClick={startOver} className="shrink-0">Start over</Button>
        </div>
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <b>Bill ki photo bhejiye.</b> HisaabMitra checks GST against GSTR-2B before you file, and nothing runs until you tap Approve.
        </p>
        {ws.business.sample && (
          <div className="flex flex-wrap gap-1">
            <Chip tone="amber">Demo business · synthetic data</Chip>
            <Chip tone="amber">Demo date: {fmtDate(a.today)}</Chip>
          </div>
        )}
      </header>

      {guideOpen ? (
        <section aria-labelledby="guide-title" className="rounded-2xl border border-sky-200 bg-sky-50 px-3 py-2 text-[13px] leading-snug text-sky-950 sm:text-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 id="guide-title" className="text-sm font-semibold">Try it in 60 seconds</h2>
            <Button small tone="ghost" onClick={() => toggleGuide(false)}>Hide</Button>
          </div>
          <ol className="flex flex-col">
            {GUIDE.map((g, i) => (
              <li key={i}>
                <button type="button" onClick={() => goTo(g.tab)} className="flex w-full items-start gap-2 rounded-lg px-1 py-1 text-left hover:bg-sky-100">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-700 text-[11px] font-bold text-white">{i + 1}</span>
                  <span>{g.text}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <button type="button" onClick={() => toggleGuide(true)} className="self-start rounded-full bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-900 ring-1 ring-sky-200 hover:bg-sky-100">
          Show &ldquo;Try it in 60 seconds&rdquo;
        </button>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={`GST to pay in cash · ${fmtPeriod(a.period)}`} labelHi="नकद GST" value={inr(a.gst.netCash)} hint={ready ? "ready to file" : "not ready to file"} tone={ready ? "green" : "amber"} />
        <Stat label="ITC held back" labelHi="रुका हुआ टैक्स क्रेडिट" value={inr(recon.itcAtRisk)}
          hint={split ? `${inr(recon.itcRecoverable)} to recover · ${inr(recon.itcBlocked)} blocked` : `${recon.counts.value_mismatch + recon.counts.missing_in_2b + recon.counts.missing_in_books} mismatches`}
          tone={recon.itcAtRisk > 0 ? "red" : "green"} />
        <Stat label="Overdue to you (MSME rule)" labelHi="आपका बकाया" value={inr(a.payments.overdueReceivable)} hint={`+ ${inr(a.payments.interestDueToYou)} interest`} tone={a.payments.overdueReceivable > 0 ? "red" : "green"} />
        <Stat label="Waiting for you" labelHi="आपकी मंज़ूरी बाकी" value={`${pending} approval${pending === 1 ? "" : "s"}`} hint={`${review} bill${review === 1 ? "" : "s"} to review`} tone={pending || review ? "violet" : "green"} />
      </div>

      <nav role="tablist" aria-label="Sections" className="flex gap-1 overflow-x-auto rounded-2xl bg-zinc-100 p-1 [scrollbar-width:none]">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => goTo(t)}
            className={`flex min-h-11 flex-1 flex-col items-center justify-center whitespace-nowrap rounded-xl px-1.5 py-1 text-[13px] font-medium sm:px-3 sm:text-sm ${tab === t ? "bg-white text-emerald-800 shadow-sm" : "text-zinc-700 hover:bg-zinc-200/60"}`}>
            <span>{t}{t === "Approvals" && pending ? ` (${pending})` : ""}</span>
            <Hi className={`font-normal ${tab === t ? "text-emerald-700" : "text-zinc-500"}`}>{TAB_HI[t]}</Hi>
          </button>
        ))}
      </nav>

      {error && (
        <div role="alert" className="sticky top-2 z-20 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 shadow-sm">
          <p className="flex-1">{error}</p>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss message" className="-m-1 min-h-9 min-w-9 rounded-lg text-red-800 hover:bg-red-100">✕</button>
        </div>
      )}

      {tab === "Add bill" && <AddBill snap={snap} run={run} busy={busy} error={error} goTo={goTo} />}
      {tab === "GST check" && <GstPanel snap={snap} run={run} busy={busy} goTo={goTo} />}
      {tab === "Payments" && <PaymentsPanel snap={snap} />}
      {tab === "Approvals" && <ApprovalsPanel snap={snap} run={run} busy={busy} />}
      {tab === "Bills" && <BillsPanel snap={snap} run={run} busy={busy} />}

      <footer className="flex flex-col items-center gap-2 pt-6 text-center text-xs text-zinc-600">
        <p>Gemini reads bills; plain, tested code does the GST maths; nothing is filed or sent without your approval.</p>
        {runtime && (
          <div className="flex flex-wrap justify-center gap-1">
            <Chip>{runtime.store === "supabase" ? "Saved in Supabase" : "Saved in memory"}</Chip>
            <Chip>{runtime.model === "none" ? "AI reading off" : `Gemini via ${runtime.model}`}</Chip>
          </div>
        )}
        <p>Built for Build 2036</p>
      </footer>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Opening your books">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-zinc-200" />
      <div className="h-4 w-64 animate-pulse rounded bg-zinc-200" />
      <div className="h-10 animate-pulse rounded-xl bg-emerald-50" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl border border-zinc-200 bg-white" />)}
      </div>
      <div className="h-12 animate-pulse rounded-2xl bg-zinc-100" />
      <p className="text-center text-sm text-zinc-600">Opening your books…</p>
    </div>
  );
}
