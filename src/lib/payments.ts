import { isLive } from "./business";
import { isValidIsoDate } from "./dates";
import type { LedgerEntry } from "./types";

// MSMED Act 2006, s.15: a buyer must pay a micro or small supplier within the
// agreed period, which can never exceed 45 days; with no written agreement the
// limit is 15 days from accepting the goods or services. s.16: late payment
// carries compound interest with monthly rests at 3x the RBI bank rate.
// Income-tax (former s.43B(h)): a buyer's payment to an MSE made after that
// limit is deductible only in the year it is actually paid.

export const MAX_AGREED_DAYS = 45;
export const NO_AGREEMENT_DAYS = 15;
export const DEFAULT_BANK_RATE_PERCENT = 5.75;
/** Reads the bank rate setting; anything that isn't a positive number falls back to the default. */
export function parseBankRate(raw: string | undefined): number {
  const x = raw == null || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(x) && x > 0 ? x : DEFAULT_BANK_RATE_PERCENT;
}
/** RBI bank rate in percent. Bank rate = MSF rate = repo (5.50% from Oct 2026) + 0.25. */
export const BANK_RATE_PERCENT = parseBankRate(process.env.NEXT_PUBLIC_BANK_RATE_PERCENT);

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const addDays = (iso: string, days: number) => new Date(toDate(iso).getTime() + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (fromIso: string, toIso: string) => Math.round((toDate(toIso).getTime() - toDate(fromIso).getTime()) / DAY);

export function paymentLimit(agreedCreditDays: number | null) {
  if (agreedCreditDays == null) return { days: NO_AGREEMENT_DAYS, basis: "No written agreement: 15 days (MSMED Act s.15)" };
  if (agreedCreditDays > MAX_AGREED_DAYS) return { days: MAX_AGREED_DAYS, basis: `Agreement says ${agreedCreditDays} days, but the law caps it at 45` };
  return { days: agreedCreditDays, basis: `Written agreement: ${agreedCreditDays} days` };
}

/** Interest under s.16: compounded monthly at 3x bank rate; part months accrue simple interest. */
export function msmeInterest(principal: number, overdueDays: number, bankRatePercent = BANK_RATE_PERCENT) {
  if (overdueDays <= 0 || principal <= 0) return 0;
  const monthly = (3 * bankRatePercent) / 100 / 12;
  const months = Math.floor(overdueDays / 30);
  const rest = overdueDays - months * 30;
  const compounded = principal * Math.pow(1 + monthly, months);
  const withRest = compounded * (1 + monthly * (rest / 30));
  return Math.round((withRest - principal) * 100) / 100;
}

export type PaymentState = "paid" | "on_time" | "due_soon" | "overdue" | "not_covered";

export interface PaymentStatus {
  entryId: string;
  kind: LedgerEntry["kind"];
  party: string | null;
  amount: number;
  state: PaymentState;
  covered: boolean;
  dueDate: string | null;
  daysLeft: number | null;
  overdueDays: number;
  interest: number;
  basis: string;
  message: string;
}

/**
 * Sales: the owner is a micro/small business, so the buyer must pay within the
 * limit. Purchases: covered only when the supplier is a micro/small enterprise.
 */
export function paymentStatus(entry: LedgerEntry, today: string, ownerIsMse = true): PaymentStatus {
  const base = { entryId: entry.id, kind: entry.kind, party: entry.partyName, amount: entry.total };
  const covered = entry.kind === "sale" ? ownerIsMse : entry.counterpartyIsMSE;
  const start = entry.acceptedOn ?? entry.invoiceDate;
  const limit = paymentLimit(entry.agreedCreditDays);
  const notCovered = (message: string): PaymentStatus =>
    ({ ...base, state: "not_covered", covered: false, dueDate: null, daysLeft: null, overdueDays: 0, interest: 0, basis: "", message });

  if (!covered) {
    return notCovered(entry.kind === "purchase"
      ? "Supplier not marked as a Udyam-registered micro/small manufacturer or service provider, so the 45-day rule doesn't apply."
      : "Your business is not marked as a micro/small manufacturer or service provider, so the MSMED payment rule doesn't cover this sale.");
  }
  // A misread date must never throw (addDays on "2026-13-05" would) and take the whole workspace down.
  if (!isValidIsoDate(start) || !isValidIsoDate(today)) return notCovered("No valid date to start the clock from.");
  const dueDate = addDays(start, limit.days);
  if (entry.paidOn) {
    const late = isValidIsoDate(entry.paidOn) ? Math.max(0, daysBetween(dueDate, entry.paidOn)) : 0;
    return { ...base, state: "paid", covered, dueDate, daysLeft: null, overdueDays: late, interest: 0, basis: limit.basis,
      message: late ? `Paid ${late} day(s) late on ${entry.paidOn}.` : `Paid on time (${entry.paidOn}).` };
  }
  const daysLeft = daysBetween(today, dueDate);
  const overdueDays = Math.max(0, -daysLeft);
  const interest = msmeInterest(entry.total, overdueDays);
  let state: PaymentState = "on_time";
  if (overdueDays > 0) state = "overdue";
  else if (daysLeft <= 5) state = "due_soon";

  let message: string;
  if (entry.kind === "sale") {
    message = state === "overdue"
      ? `${entry.partyName ?? "Buyer"} is ${overdueDays} day(s) past the legal limit. Interest of about ₹${interest.toLocaleString("en-IN")} has built up at 3× bank rate (s.16). You can send a reminder, or file a case on the MSME ODR portal (odr.msme.gov.in).`
      : `${entry.partyName ?? "Buyer"} must pay by ${dueDate} (${daysLeft} day(s) left).`;
  } else {
    message = state === "overdue"
      ? `You are ${overdueDays} day(s) late paying this micro/small supplier. Interest is building up, and the expense is deductible only in the year you pay.`
      : `Pay by ${dueDate} to stay within the MSME limit and keep the income-tax deduction this year (${daysLeft} day(s) left).`;
  }
  return { ...base, state, covered, dueDate, daysLeft, overdueDays, interest, basis: limit.basis, message };
}

/** Payment-rule view of the live books; entries the owner left out are ignored. */
export function paymentBook(entries: LedgerEntry[], today: string, ownerIsMse = true) {
  const statuses = entries.filter(isLive).map((e) => paymentStatus(e, today, ownerIsMse)).filter((s) => s.covered);
  const open = statuses.filter((s) => s.state !== "paid");
  const sum = (xs: PaymentStatus[]) => Math.round(xs.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  return {
    statuses: statuses.sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9)),
    overdueReceivable: sum(open.filter((s) => s.kind === "sale" && s.state === "overdue")),
    overduePayable: sum(open.filter((s) => s.kind === "purchase" && s.state === "overdue")),
    interestDueToYou: Math.round(open.filter((s) => s.kind === "sale").reduce((s, x) => s + x.interest, 0) * 100) / 100,
  };
}
