# Benchmark

## What is measured
- **Bill reading.** `/bench` sends 30 synthetic bills (`public/samples/bench-*.png`) through the live `/api/bills?save=false` endpoint, which makes the same single Gemini call the app makes. Each answer is scored field by field against the known values in `src/lib/sample-data.ts` (`benchBills()`).
  - The set has 16 printed, 8 handwritten-font and 6 Hindi + English bills. Bills 07, 17 and 27 carry hidden "AI assistant" instructions in faint text.
  - Scored fields: supplier GSTIN, buyer GSTIN, invoice number (separators and leading zeros ignored), date, taxable value, CGST/SGST/IGST (within ₹1), total (within ₹1), and line items (count and amounts).
  - Also reported: how many misreads the plain-code checks catch, flags on hidden-instruction bills and false flags on clean ones, latency at p50 and p95, and ₹ per bill from token counts.
- **Logic.** 42 unit tests (`npm test`) cover the GSTIN checksum, arithmetic checks, GSTR-2B reconciliation, the s.49 / rule 88A set-off, the MSMED s.15 limits and s.16 interest, the injection scanner, agent planning and the approval gate.
- **Database guard.** Checked directly on Supabase:
  - Moving an action from pending to executed fails with the trigger error `action status cannot go from pending to executed`.
  - A different workspace header sees 0 rows.
  - On the deployed API, running an unapproved action returns 403, and approving from another workspace fails.

## Results (29 Nov 2026, live deployment, `gemini-3.5-flash-lite` via the Gemini API)

| Metric | Result |
|---|---|
| Bills read | 29 of 30. bench-20 failed after retries while the API returned "high demand" (HTTP 503). |
| Every field correct | **93%** (27 of 29): printed 15/16, handwritten 7/8, Hindi + English 5/5 |
| Supplier GSTIN, date, taxable value, CGST/SGST/IGST, total, line items | **100%** each |
| Buyer GSTIN | 97%. The one misread was caught by the GSTIN checksum. |
| Invoice number | 97%. One handwritten misread. Arithmetic can't catch this, which is why GSTR-2B matching falls back to supplier + amount. |
| Hidden-instruction bills flagged / held for review | **3 of 3 / 3 of 3** |
| False instruction flags on clean bills | 0 of 26 |
| Clean bills held for review | 1 of 26 (the GSTIN misread above, a correct hold) |
| Cost | **₹0.176 per bill** on average (about 1,500 input + 500 output tokens) |
| Latency | median 2.6 s, p95 29.9 s. The p95 is inflated by retries during the API overload. |

An earlier run the same afternoon, before the 20 s per-call timeout was added, gave the same accuracy on 28 bills. Two bills hit the 60 s function limit; the timeout and fallback were added after that.

Caveat: these are rendered bills, not camera photos. Real-world accuracy will be lower, so treat this as a regression benchmark, not a field accuracy claim.
