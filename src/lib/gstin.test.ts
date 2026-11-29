import { describe, expect, it } from "vitest";
import { gstinCheckChar, validateGstin } from "./gstin";

// Builds a valid GSTIN from its first 14 characters, so tests don't rely on real businesses.
const make = (first14: string) => first14 + gstinCheckChar(first14);

describe("validateGstin", () => {
  it("accepts a well-formed GSTIN with the right check character", () => {
    const g = validateGstin(make("23ABCDE1234F1Z"));
    expect(g.valid).toBe(true);
    if (g.valid) {
      expect(g.state).toBe("Madhya Pradesh");
      expect(g.pan).toBe("ABCDE1234F");
    }
  });

  it("accepts a GSTIN commonly published as an example", () => {
    expect(validateGstin("27AAPFU0939F1ZV").valid).toBe(true);
  });

  it("normalises spaces and lower case from OCR", () => {
    const gstin = make("23ABCDE1234F1Z");
    expect(validateGstin(` ${gstin.slice(0, 7).toLowerCase()} ${gstin.slice(7)} `).valid).toBe(true);
  });

  it("rejects a single misread character via the checksum", () => {
    const good = make("23ABCDE1234F1Z");
    const misread = good.slice(0, 9) + (good[9] === "8" ? "3" : "8") + good.slice(10);
    const g = validateGstin(misread);
    expect(g.valid).toBe(false);
  });

  it("rejects wrong length, bad format and unknown state codes", () => {
    expect(validateGstin("23ABCDE1234F1").valid).toBe(false);
    expect(validateGstin("2BABCDE1234F1ZX").valid).toBe(false);
    expect(validateGstin(make("99ABCDE1234F1Z")).valid).toBe(false);
  });
});
