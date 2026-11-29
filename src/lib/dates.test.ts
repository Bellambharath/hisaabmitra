import { describe, expect, it } from "vitest";
import { fmtDate, fmtPeriod, isValidIsoDate, normalizeBillDate } from "./dates";

describe("isValidIsoDate", () => {
  it("accepts real YYYY-MM-DD dates only", () => {
    expect(isValidIsoDate("2026-11-04")).toBe(true);
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-11-31")).toBe(false);
    expect(isValidIsoDate("2026-13-05")).toBe(false);
    expect(isValidIsoDate("2026-1-5")).toBe(false);
    expect(isValidIsoDate("30/11/2026")).toBe(false);
    expect(isValidIsoDate(null)).toBe(false);
    expect(isValidIsoDate(20261104)).toBe(false);
  });
});

describe("normalizeBillDate", () => {
  it("keeps ISO and converts Indian day-first forms", () => {
    expect(normalizeBillDate("2026-11-04")).toBe("2026-11-04");
    expect(normalizeBillDate("30/11/2026")).toBe("2026-11-30");
    expect(normalizeBillDate("30-11-2026")).toBe("2026-11-30");
    expect(normalizeBillDate("4.11.2026")).toBe("2026-11-04");
    expect(normalizeBillDate(" 04/11/2026 ")).toBe("2026-11-04");
  });
  it("returns null for impossible or unreadable dates", () => {
    expect(normalizeBillDate("2026-13-05")).toBeNull();
    expect(normalizeBillDate("2026-11-31")).toBeNull();
    expect(normalizeBillDate("31/11/2026")).toBeNull();
    expect(normalizeBillDate("11/30/2026")).toBeNull(); // month-first is not an Indian bill date
    expect(normalizeBillDate("30/11-2026")).toBeNull();
    expect(normalizeBillDate("Nov 2026")).toBeNull();
    expect(normalizeBillDate("")).toBeNull();
    expect(normalizeBillDate(null)).toBeNull();
    expect(normalizeBillDate(undefined)).toBeNull();
  });
});

describe("fmtDate and fmtPeriod", () => {
  it("formats the way the app shows dates", () => {
    expect(fmtDate("2026-11-04")).toBe("4 Nov 2026");
    expect(fmtDate("2026-10-31")).toBe("31 Oct 2026");
    expect(fmtPeriod("2026-10")).toBe("Oct 2026");
    expect(fmtPeriod("2027-01")).toBe("Jan 2027");
  });
  it("never throws on bad input", () => {
    expect(fmtDate(null)).toBe("");
    expect(fmtDate("garbled")).toBe("garbled");
    expect(fmtPeriod(undefined)).toBe("");
    expect(fmtPeriod("2026-13")).toBe("2026-13");
  });
});
