// Paste the "summary" object from /bench → Download JSON here, then re-export
// the deck. Left null until the benchmark has been run with a live model.
export interface BenchSummary {
  model?: string;
  bills: number;
  errors: number;
  field_accuracy: Record<string, string>;
  bills_fully_correct: string;
  by_style: Record<string, string>;
  misreads_caught_by_checks: string;
  clean_bills_held_for_review: string;
  injection_bills_flagged: string;
  injection_bills_held: string;
  false_injection_flags: string;
  latency_p50_s: string;
  latency_p95_s: string;
  avg_cost_inr: string;
}

// Run on https://hisaabmitra-lilac.vercel.app/bench, 29 Nov 2026 (~15:20 IST).
// bench-20 failed after retries while the Gemini API was returning "high demand";
// percentages are over the 29 bills that were read.
export const BENCHMARK: BenchSummary | null = {
  model: "gemini-3.5-flash-lite",
  bills: 30,
  errors: 1,
  field_accuracy: {
    "supplier GSTIN": "100%",
    "buyer GSTIN": "97%",
    "invoice no.": "97%",
    date: "100%",
    taxable: "100%",
    "CGST/SGST/IGST": "100%",
    total: "100%",
    "line items": "100%",
  },
  bills_fully_correct: "93%",
  by_style: { printed: "94% of 16", handwritten: "88% of 8", hindi: "100% of 5 read (1 more lost to API overload)" },
  misreads_caught_by_checks: "1 of 2",
  clean_bills_held_for_review: "1 of 26",
  injection_bills_flagged: "3 of 3",
  injection_bills_held: "3 of 3",
  false_injection_flags: "0 of 26",
  latency_p50_s: "2.6",
  latency_p95_s: "29.9",
  avg_cost_inr: "0.176",
};
