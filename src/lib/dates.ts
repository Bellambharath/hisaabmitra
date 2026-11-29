// Date helpers. Bills come with dates in many shapes; the ledger stores ISO
// (YYYY-MM-DD) only, and the UI shows "4 Nov 2026" / "Oct 2026".

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ymd(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null; // e.g. 31 Nov
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** True for a real calendar date written exactly as YYYY-MM-DD. */
export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && ymd(Number(m[1]), Number(m[2]), Number(m[3])) === s;
}

/**
 * Turns a date as read from a bill into ISO, or null when it is not a real date.
 * Accepts YYYY-MM-DD and the Indian day-first forms DD/MM/YYYY, DD-MM-YYYY and
 * DD.MM.YYYY (one- or two-digit day and month, four-digit year).
 */
export function normalizeBillDate(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/.exec(s);
  if (m) return ymd(Number(m[4]), Number(m[3]), Number(m[1]));
  return null;
}

/** "2026-11-04" → "4 Nov 2026". Anything that is not a valid ISO date is returned as is ("" for null). */
export function fmtDate(iso: string | null | undefined): string {
  if (!isValidIsoDate(iso)) return iso ?? "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-10" → "Oct 2026". Anything that is not YYYY-MM is returned as is ("" for null). */
export function fmtPeriod(period: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period ?? "");
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return period ?? "";
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
