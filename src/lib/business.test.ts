import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_DATE, isLive, ownerIsMse, todayIST, workspaceToday } from "./business";
import { SAMPLE_BUSINESS } from "./sample-data";
import type { Business } from "./types";

const biz = (over: Partial<Business> = {}): Business => ({ ...SAMPLE_BUSINESS, ...over });

afterEach(() => vi.useRealTimers());

describe("todayIST", () => {
  it("rolls over to the next day at 18:30 UTC", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T18:29:00Z"));
    expect(todayIST()).toBe("2026-11-29");
    vi.setSystemTime(new Date("2026-11-29T18:31:00Z"));
    expect(todayIST()).toBe("2026-11-30");
  });
});

describe("workspaceToday", () => {
  it("pins the sample business to the demo date and uses the real clock otherwise", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-15T06:00:00Z"));
    expect(DEMO_DATE).toBe("2026-11-29");
    expect(workspaceToday({ business: biz({ sample: true }) })).toBe(DEMO_DATE);
    expect(workspaceToday({ business: biz({ sample: false }) })).toBe("2027-01-15");
  });
});

describe("ownerIsMse", () => {
  it("covers micro and small manufacturers and service providers, and missing activity", () => {
    expect(ownerIsMse(biz({ udyamCategory: "micro", activity: "manufacturing" }))).toBe(true);
    expect(ownerIsMse(biz({ udyamCategory: "small", activity: "services" }))).toBe(true);
    expect(ownerIsMse(biz({ udyamCategory: "micro", activity: undefined }))).toBe(true);
  });
  it("excludes traders and medium enterprises", () => {
    expect(ownerIsMse(biz({ udyamCategory: "micro", activity: "trading" }))).toBe(false);
    expect(ownerIsMse(biz({ udyamCategory: "medium", activity: "manufacturing" }))).toBe(false);
  });
});

describe("isLive", () => {
  it("is false only for entries the owner left out", () => {
    expect(isLive({ status: "ok" })).toBe(true);
    expect(isLive({ status: "needs_review" })).toBe(true);
    expect(isLive({ status: "excluded" })).toBe(false);
  });
});
