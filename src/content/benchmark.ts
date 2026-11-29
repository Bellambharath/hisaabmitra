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

export const BENCHMARK: BenchSummary | null = null;
