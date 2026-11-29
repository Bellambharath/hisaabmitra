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

## Results
_Bill-reading results go here after the first run with a live model. Open `/bench`, click **Run benchmark**, download the JSON, and paste its `summary` into `src/content/benchmark.ts` so the deck picks it up._

Caveat: these are rendered bills, not camera photos. Real-world accuracy will be lower, so treat this as a regression benchmark, not a field accuracy claim.
