import type { ReactNode } from "react";
import { Poppins } from "next/font/google";
import { BENCHMARK } from "@/content/benchmark";
import { DECK } from "@/content/deck";

// The 15-slide submission deck, laid out on the official Build 2036 template
// (its own background artwork, slide order and headings). Print to PDF at
// 1280 x 720: Chrome → Print → Save as PDF, margins none, background graphics on.

const poppins = Poppins({ subsets: ["latin", "devanagari"], weight: ["400", "500", "600", "700"] });
const RED = "#980000";

function Slide({ bg = "content", title, children }: { bg?: "title" | "content" | "end"; title?: string; children?: ReactNode }) {
  return (
    <section className="slide relative overflow-hidden bg-white" style={{ width: 1280, height: 720, backgroundImage: `url(/deck/bg-${bg}.jpg)`, backgroundSize: "100% 100%" }}>
      {title && <h2 className="absolute text-[27px] font-medium leading-tight" style={{ left: 44, top: 104, color: RED }}>{title}</h2>}
      {children}
    </section>
  );
}

const Body = ({ children, top = 160 }: { children: ReactNode; top?: number }) => (
  <div className="absolute text-[17px] leading-snug text-[#3a3a3a]" style={{ left: 44, right: 44, top, bottom: 34 }}>{children}</div>
);

function Card({ title, children, icon }: { title: string; children: ReactNode; icon?: string }) {
  return (
    <div className="rounded-2xl border border-[#eee] bg-[#fafafa] p-5">
      <p className="flex items-center gap-2 text-[19px] font-semibold text-[#1f1f1f]">{icon && <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#ffe9e9] text-[18px]">{icon}</span>}{title}</p>
      <div className="mt-2 text-[16px] leading-relaxed text-[#4a4a4a]">{children}</div>
    </div>
  );
}

function Phone({ src, caption }: { src: string; caption: string }) {
  return (
    <figure className="flex flex-col items-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={caption} className="h-[430px] rounded-[18px] border-[5px] border-[#1f1f1f] object-cover object-top shadow-lg" />
      <figcaption className="mt-2 max-w-[260px] text-center text-[13.5px] text-[#4a4a4a]">{caption}</figcaption>
    </figure>
  );
}

const Arrow = () => <span className="self-center text-[22px] text-[#c00]">→</span>;

function Step({ n, title, sub, ai }: { n: number; title: string; sub: string; ai?: boolean }) {
  return (
    <div className={`w-[176px] rounded-2xl border p-3 ${ai ? "border-[#f3b4b4] bg-[#fff1f1]" : "border-[#e6e6e6] bg-white"}`}>
      <p className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: ai ? "#c00" : "#777" }}>{ai ? "AI · step " : "code · step "}{n}</p>
      <p className="text-[15.5px] font-semibold text-[#1f1f1f]">{title}</p>
      <p className="mt-1 text-[12.5px] leading-snug text-[#555]">{sub}</p>
    </div>
  );
}

export default function Deck() {
  const b = BENCHMARK;
  return (
    <div className={`${poppins.className} deck flex overflow-x-hidden flex-col items-center gap-6 bg-[#ddd] py-6 print:gap-0 print:bg-white print:py-0`}>
      <style>{`@page { size: 1280px 720px; margin: 0 } @media print { .slide { break-after: page } }`}</style>

      {/* 1 */}
      <Slide bg="title">
        <div className="absolute text-[#202729]" style={{ left: 58, right: 58, top: 474 }}>
          <p className="text-[21px] font-medium">Team Name : <span className="font-semibold">{DECK.teamName}</span></p>
          <p className="mt-2 text-[21px] font-medium">Team Leader Name : <span className="font-semibold">{DECK.leader}</span></p>
          <p className="mt-2 text-[19px] font-medium leading-snug">Problem Statement : <span className="font-normal">Frontier 06, The Rise of New India (MSME digitisation). Micro businesses lose GST credit and get paid late because their books live on paper. HisaabMitra is an AI munim that reads bills, checks GST before filing, tracks the MSME 45-day rule, and asks before it files anything.</span></p>
        </div>
      </Slide>

      {/* 2 */}
      <Slide title="Brief about the Prototype:">
        <Body>
          <blockquote className="rounded-2xl bg-[#fff1f1] px-6 py-4">
            <p className="text-[25px] font-semibold leading-snug text-[#1f1f1f]">“Low-cost inference combined with agents that hide complexity is the key to massive diffusion.”</p>
            <p className="mt-2 text-[14px] text-[#555]">Nandan Nilekani, India AI Summit 2026 panel, New Delhi (ANI, 20 Feb 2026). On a farmer or small producer using an agent in their own language: “then suddenly this is inclusion at a massive scale”.</p>
          </blockquote>
          <p className="mt-5 text-[19px] leading-snug text-[#2a2a2a]"><b>HisaabMitra is that agent for a small producer&apos;s back office.</b> A micro namkeen and masala maker in Indore photographs a bill, printed or handwritten, Hindi or English. HisaabMitra keeps the books, checks GST against GSTR-2B <i>before</i> filing, chases late payments under the MSME 45-day rule, and prepares the return and reminders, but only after the owner taps <b>Approve</b>.</p>
          <div className="mt-5 grid grid-cols-4 gap-3 text-center">
            {[["1", "AI call per bill (reading only)"], ["100%", "of GST maths in plain, tested code"], ["0", "filings or messages without approval"], [String(DECK.unitTests), "unit tests, incl. a tricky-bill attack"]].map(([k, v]) => (
              <div key={v} className="rounded-2xl border border-[#eee] bg-[#fafafa] p-3"><p className="text-[30px] font-bold" style={{ color: RED }}>{k}</p><p className="text-[13px] text-[#555]">{v}</p></div>
            ))}
          </div>
        </Body>
      </Slide>

      {/* 3 */}
      <Slide title="Opportunity">
        <Body>
          <div className="grid grid-cols-3 gap-4">
            <Card icon="🔍" title="How is it different?">
              <ul className="list-disc space-y-1.5 pl-4">
                <li>Vyapar, Khatabook and Tally record what you type; HisaabMitra starts from a photo and checks GSTR-2B before you file.</li>
                <li>GSTR-2B reconciliation tools are built for CAs and run <b>after</b> the books are made.</li>
                <li>HisaabMitra starts from a <b>photo</b> (even handwritten Hindi) and checks <b>before filing</b>.</li>
                <li>It also enforces the <b>MSMED Act payment rule</b>, which most tools ignore.</li>
              </ul>
            </Card>
            <Card icon="🧩" title="How does it solve the problem?">
              <ul className="list-disc space-y-1.5 pl-4">
                <li>Flags ITC at risk: supplier under-reported, never filed, wrong GSTIN, cash memo.</li>
                <li>Claims only what bill and GSTR-2B both support; cash tax uses the legal set-off order.</li>
                <li>Due dates under s.15 (15 days, or agreed days capped at 45) with s.16 interest at 3× bank rate.</li>
                <li>Drafts filing figures, CA pack and payment reminders in Hindi (Devanagari) + Hinglish for approval.</li>
              </ul>
            </Card>
            <Card icon="⭐" title="USP">
              <ul className="list-disc space-y-1.5 pl-4">
                <li><b>Frugal AI:</b> one small-model call per bill; everything else is deterministic.</li>
                <li><b>Trustworthy:</b> every rupee is reproducible and unit-tested.</li>
                <li><b>Safe by design:</b> owner approval is enforced in the database, bound to the exact figures.</li>
                <li><b>Tricky bills can&apos;t steer it:</b> hidden AI instructions are flagged and ignored.</li>
              </ul>
            </Card>
          </div>
        </Body>
      </Slide>

      {/* 4 */}
      <Slide title="List of features offered by the solution">
        <Body>
          <div className="grid grid-cols-3 gap-4">
            <Card icon="📷" title="Bill Reader">Photo → parties, GSTINs, invoice no. and date, line items, HSN, tax split. The model returns null rather than guess.</Card>
            <Card icon="✅" title="Plain-code checks">GSTIN check character, qty × rate, items add up, taxes add up, CGST+SGST vs IGST by state.</Card>
            <Card icon="🧾" title="GST mismatch flag before filing">Bills vs GSTR-2B: mismatch, not filed by supplier, missing in books, no ITC. Cash tax with s.49 / rule 88A set-off.</Card>
            <Card icon="⏱️" title="45-day payment tracker">Who owes you, who you owe; s.16 interest; income-tax deduction warning (former s.43B(h)) on late payments to MSEs.</Card>
            <Card icon="✋" title="Confirm before filing">Agent proposes GSTR-3B figures, CA pack, reminders. Nothing runs until the owner approves; the database enforces it.</Card>
            <Card icon="🛡️" title="Tricky-bill shield">Text on a bill that tries to instruct the AI is copied out, flagged, held for review and kept out of the return.</Card>
          </div>
          <p className="mt-4 text-[14px] text-[#666]">Mobile-first web app; reads Hindi and English bills; payment reminders drafted in Hindi and Hinglish, shown before you approve. Every browser gets its own private workspace (row-level security).</p>
        </Body>
      </Slide>

      {/* 5 */}
      <Slide title="Process flow diagram">
        <Body top={170}>
          <div className="flex items-stretch gap-2">
            <Step n={1} ai title="Read the bill" sub="One Gemini Flash-Lite call → strict JSON schema. Hidden instructions copied out, never followed." />
            <Arrow />
            <Step n={2} title="Check it" sub="GSTIN checksum, arithmetic, tax type, injection scanner. Fails → held for review." />
            <Arrow />
            <Step n={3} title="Book it" sub="Sale or purchase by GSTIN; saved to Supabase (per-workspace RLS)." />
            <Arrow />
            <Step n={4} title="GST check" sub="Match vs GSTR-2B; claim only what both support; s.49 set-off → cash tax." />
            <Arrow />
            <Step n={5} title="Payment rule" sub="s.15 due dates, s.16 interest, deduction warning." />
          </div>
          <div className="mt-5 flex items-center justify-center gap-3">
            <div className="w-[300px] rounded-2xl border border-[#e6e6e6] bg-white p-3 text-center"><p className="text-[15.5px] font-semibold">Agent proposes</p><p className="text-[12.5px] text-[#555]">File GSTR-3B · share with CA · send reminder. Planner reads numbers and statuses only, never bill text.</p></div>
            <Arrow />
            <div className="w-[300px] rounded-2xl border-2 border-[#c00] bg-[#fff1f1] p-3 text-center"><p className="text-[15.5px] font-semibold text-[#c00]">Owner approves ✋</p><p className="text-[12.5px] text-[#555]">Approval bound to a SHA-256 of the exact payload; Postgres trigger blocks pending → executed.</p></div>
            <Arrow />
            <div className="w-[300px] rounded-2xl border border-[#e6e6e6] bg-white p-3 text-center"><p className="text-[15.5px] font-semibold">Prepared, not sent</p><p className="text-[12.5px] text-[#555]">Return figures to enter on the portal, CSV for the CA, WhatsApp link the owner taps.</p></div>
          </div>
          <p className="mt-5 text-[14px] text-[#666]">Red = the only AI step. Everything else is deterministic TypeScript with unit tests.</p>
        </Body>
      </Slide>

      {/* 6 */}
      <Slide title="Wireframes/Mock diagrams of the proposed solution">
        <div className="absolute flex justify-center gap-10" style={{ left: 44, right: 44, top: 150 }}>
          <Phone src="/deck/shot-gst.png" caption="GST check before filing: bills vs GSTR-2B, ITC held back, cash tax" />
          <Phone src="/deck/shot-payments.png" caption="MSME payment rule: overdue buyers, interest, your due payments" />
          <Phone src="/deck/shot-approvals-pending.png" caption="Agent proposals wait for the owner's Approve" />
        </div>
      </Slide>

      {/* 7 */}
      <Slide title="Architecture diagram of the proposed solution">
        <Body>
          <div className="grid grid-cols-[1fr_1.35fr_1fr] gap-4">
            <div className="flex flex-col gap-3">
              <Card icon="📱" title="Owner's phone">Next.js PWA (mobile web). Workspace id in the browser; Approve / Reject taps.</Card>
              <Card icon="📲" title="Outputs">GSTR-3B figures (download), CA pack (CSV), WhatsApp reminder link.</Card>
            </div>
            <div className="rounded-2xl border-2 border-[#c00] bg-white p-4">
              <p className="text-[17px] font-semibold">Vercel functions (Mumbai, bom1)</p>
              <div className="mt-2 rounded-xl bg-[#fff1f1] p-3 text-[14px]"><b className="text-[#c00]">AI:</b> Bill Reader → Gemini 3.5 Flash-Lite (Gemini API or Vercel AI Gateway), zod schema</div>
              <div className="mt-2 rounded-xl bg-[#f4f4f4] p-3 text-[14px]"><b>Plain code:</b> GSTIN checksum · arithmetic checks · injection scanner · GSTR-2B parser & reconciliation · s.49 set-off · MSMED s.15/16 · deterministic planner · approval + payload hash</div>
              <p className="mt-2 text-[13px] text-[#666]">Bill images are not stored, only extracted figures.</p>
            </div>
            <div className="flex flex-col gap-3">
              <Card icon="🗄️" title="Supabase Postgres">Row-level security per workspace; trigger allows only pending → approved/rejected → executed and freezes the payload.</Card>
              <div className="rounded-2xl bg-[#fff1f1] p-3 text-[13.5px] leading-snug"><b>Frugal AI</b> (IIT Madras CeRAI, arXiv 2611.27189): the framework “asks whether AI is needed at all”, then “chooses the smallest sufficient model”.</div>
            </div>
          </div>
        </Body>
      </Slide>

      {/* 8 */}
      <Slide title="Technologies to be used in the solution:">
        <Body>
          <div className="grid grid-cols-3 gap-4">
            <Card icon="🧠" title="AI">Google Gemini 3.5 Flash-Lite (vision, structured JSON) via @google/genai or Vercel AI Gateway (AI SDK v7)</Card>
            <Card icon="⚛️" title="App">Next.js 16 (App Router, TypeScript), React 19, Tailwind CSS 4, mobile-first PWA</Card>
            <Card icon="🧮" title="Logic">Plain TypeScript modules + zod 4 validation; vitest ({DECK.unitTests} tests)</Card>
            <Card icon="🗄️" title="Data">Supabase Postgres (Mumbai): RLS policies, plpgsql approval trigger, SQL migrations</Card>
            <Card icon="☁️" title="Hosting">Vercel (functions in bom1), GitHub (public repo)</Card>
            <Card icon="🇮🇳" title="India stack fit">GSTR-2B JSON (GST portal), GSTIN, MSMED Act 2006, WhatsApp; roadmap: Account Aggregator, ONDC</Card>
          </div>
        </Body>
      </Slide>

      {/* 9 */}
      <Slide title="Estimated implementation cost (optional):">
        <Body>
          <div className="grid grid-cols-2 gap-5">
            <Card icon="🧾" title="AI cost per bill">
              {b ? <p>Measured on the live 30-bill benchmark with {b.model}: <b>≈ ₹{b.avg_cost_inr} per bill</b> (about 1,500 input + 500 output tokens), ₹85 per $.</p> :<p>Estimated <b>≈ ₹0.2 per bill</b>: ~1,500 input + ~800 output tokens at Gemini 3.5 Flash-Lite list price ($0.30 / $2.50 per million tokens, Vercel AI Gateway, 29 Nov 2026), ₹85 per $.</p>}
              <p className="mt-2">A small manufacturer with 150 bills a month ≈ <b>₹{b ? Math.round(150 * Number(b.avg_cost_inr)) : 30}/month</b> of AI.</p>
            </Card>
            <Card icon="☁️" title="Platform">
              <p><b>Pilot (hundreds of shops):</b> Vercel Hobby + Supabase Free tiers, ₹0 platform cost.</p>
              <p className="mt-2"><b>Scale:</b> Vercel Pro + Supabase Pro, roughly $45 (≈ ₹3,800) a month at list prices, before usage.</p>
            </Card>
            <Card icon="💡" title="Why it stays cheap">AI only reads; GST maths, matching and planning run as code at near-zero cost. No GPU, no fine-tuning.</Card>
            <Card icon="🏷️" title="Business model (hypothesis)">Freemium for micro units; ~₹149/month for GST check + payment chase; CA-partner channel; lender referrals once AA loan files ship.</Card>
          </div>
        </Body>
      </Slide>

      {/* 10 */}
      <Slide title="Snapshots of the prototype">
        <div className="absolute flex justify-center gap-10" style={{ left: 44, right: 44, top: 150 }}>
          <Phone src="/deck/shot-tricky.png" caption="Tricky bill: hidden AI instructions flagged; fake GSTIN fails; held for review" />
          <Phone src="/deck/shot-filing-proposed.png" caption="After the owner leaves out the tricky bill: GSTR-3B proposal (₹12,554 cash, ₹4,180.50 ITC) waits for approval" />
          <Phone src="/deck/shot-approvals-done.png" caption="Reminder shown in Hindi before approval; sent only from the owner's WhatsApp" />
        </div>
      </Slide>

      {/* 11 */}
      <Slide title="Prototype Performance report/Benchmarking">
        <Body>
          <div className="grid grid-cols-2 gap-5">
            {b ? (
              <Card icon="📊" title={`Bill reading: ${b.bills} labelled bills, live API (${b.model ?? "Gemini"})`}>
                <p>Every field right: <b>{b.bills_fully_correct}</b> of bills (printed {b.by_style.printed}, handwritten {b.by_style.handwritten}, Hindi {b.by_style.hindi}).</p>
                <p className="mt-1">Total, taxes, dates, line items and supplier GSTIN: <b>{b.field_accuracy.total}</b>. Invoice no. {b.field_accuracy["invoice no."]}, buyer GSTIN {b.field_accuracy["buyer GSTIN"]}; the GSTIN misread was caught by the checksum.</p>
                <p className="mt-1">≈ <b>₹{b.avg_cost_inr}</b> per bill · median {b.latency_p50_s}s{b.errors ? `; ${b.errors} bill failed after retries during a Gemini overload` : ""}.</p>
                <p className="mt-1 text-[12.5px] text-[#777]">Rendered synthetic bills, not camera photos; real-world accuracy will be lower.</p>
              </Card>
            ) : (
              <Card icon="📊" title="Bill-reading benchmark">
                <p>30 labelled synthetic bills (printed, handwritten-style, Hindi + English; 3 with hidden instructions), scored field by field through the live API at <b>/bench</b>.</p>
                <p className="mt-1 text-[12.5px] text-[#777]">Results are filled in from the benchmark run.</p>
              </Card>
            )}
            <Card icon="🛡️" title="Tricky-bill (prompt-injection) tests">
              {b ? <p>Hidden-instruction bills flagged <b>{b.injection_bills_flagged}</b>, held <b>{b.injection_bills_held}</b>; false flags on clean bills {b.false_injection_flags}.</p> : null}
              <p className="mt-1">Unit tests: injected text flagged even when the model misses it; fake GSTIN still fails; no filing proposed while a bill is held.</p>
            </Card>
            <Card icon="✋" title="Approval gate, tested on the live database">
              <ul className="list-disc space-y-1 pl-4">
                <li>Run an unapproved action → <b>403</b> (API) and <b>trigger error</b> (Postgres).</li>
                <li>Change payload after approval → refused (hash + trigger).</li>
                <li>Another workspace → <b>0 rows</b> visible (RLS).</li>
              </ul>
            </Card>
            <Card icon="🧮" title={`GST & payment logic: ${DECK.unitTests} unit tests, all passing`}>
              <p>Demo month: 7 GSTR-2B rows → 2 matched, 1 mismatch, 1 not filed by supplier, 1 missing in books, 1 no-ITC, 1 held; <b>₹10,745.50 ITC</b> held back before filing: ₹3,833.50 recoverable from 2 suppliers, ₹6,912 blocked from a suspicious bill. Set-off order, s.15 limits (15 / 45 days) and s.16 compounding verified.</p>
            </Card>
          </div>
        </Body>
      </Slide>

      {/* 12 */}
      <Slide title="Additional Details/Future Development (if any)">
        <Body>
          <div className="grid grid-cols-4 gap-4">
            <Card icon="🎙️" title="Hindi voice notes">“Sharma ji ka kitna baaki hai?” Ask the books by voice, in Hindi and Malwi; bills described by voice when there&apos;s no paper.</Card>
            <Card icon="🏦" title="Account Aggregator loan files">Consent-based cash-flow and GST history, packaged for lenders through India&apos;s AA network.</Card>
            <Card icon="🎯" title="Scheme matcher">Matches the business to central and MP MSME schemes and subsidies, with eligibility explained.</Card>
            <Card icon="🛒" title="ONDC">Turn the ledger&apos;s best-sellers into an ONDC seller catalogue and reconcile network orders automatically.</Card>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-4">
            <Card icon="📨" title="WhatsApp Business channel">Send bills on WhatsApp; approvals as WhatsApp buttons.</Card>
            <Card icon="🏛️" title="Direct filing via a GSP">Submit GSTR-3B through a licensed GST Suvidha Provider, still behind owner approval.</Card>
            <Card icon="🧪" title="Field pilot in Indore">Real bill photos from Indore&apos;s small manufacturers to measure accuracy and ITC recovered.</Card>
          </div>
        </Body>
      </Slide>

      {/* 13 */}
      <Slide title="GitHub & Demo video URL">
        <Body top={190}>
          <div className="flex flex-col gap-5 text-[22px]">
            <p><span className="inline-block w-[210px] font-semibold">GitHub</span><span className="text-[#c00]">{DECK.repoUrl}</span></p>
            <p><span className="inline-block w-[210px] font-semibold">Demo video</span><span className="text-[#c00]">{DECK.videoUrl || "(link to be added)"}</span></p>
            <p><span className="inline-block w-[210px] font-semibold">Live prototype</span><span className="text-[#c00]">{DECK.liveUrl}</span></p>
            <p><span className="inline-block w-[210px] font-semibold">Benchmark</span><span className="text-[#c00]">{DECK.liveUrl}/bench</span></p>
          </div>
          <p className="mt-8 text-[15px] text-[#666]">Demo uses a synthetic business (Annapurna Foods, Indore); all GSTINs and names are made up.</p>
        </Body>
      </Slide>

      {/* 14 */}
      <Slide title="Impact: Madhya Pradesh first, Bharat by 2036">
        <Body>
          <div className="grid grid-cols-3 gap-4">
            {[["61.97 lakh", "MSMEs in Madhya Pradesh"], ["99.2%", "of MP's 28.7 lakh Udyam-registered MSMEs are micro"], ["33.2 lakh", "informal micro units on the Udyam Assist Platform"]].map(([k, v]) => (
              <div key={v} className="rounded-2xl border border-[#eee] bg-[#fafafa] p-4"><p className="text-[38px] font-bold leading-none" style={{ color: RED }}>{k}</p><p className="mt-2 text-[15px] text-[#444]">{v}</p></div>
            ))}
          </div>
          <p className="mt-1.5 text-[12.5px] text-[#777]">Source: Ministry of MSME, Udyam state-wise dashboard (dashboard.msme.gov.in), read 29 Nov 2026. MP ≈ 6% of India&apos;s 10.26 crore MSMEs.</p>
          <div className="mt-3 grid grid-cols-3 gap-4">
            <Card icon="💰" title="Credit recovered, fraud blocked">Per business, demo month: ₹3,834 to recover, ₹6,912 suspicious credit blocked, ₹1.0 lakh overdue with about ₹740 interest made visible, for about ₹26 of AI a month.</Card>
            <Card icon="⏱️" title="Paid on time">The 15/45-day rule and 3× bank-rate interest become visible, and a polite reminder is one tap away.</Card>
            <Card icon="🏦" title="Credit-ready by 2036">Clean digital books today become Account Aggregator loan files tomorrow, for units banks can&apos;t see now.</Card>
          </div>
        </Body>
      </Slide>

      {/* 15 */}
      <Slide bg="end" />
    </div>
  );
}
