// GSTIN validation: format + mod-36 check character, and state-code lookup.
// A GSTIN is 15 characters: 2-digit state code, 10-character PAN,
// 1 entity number, the letter Z (default), and a check character.

const CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab",
  "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi",
  "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram",
  "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep",
  "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh",
  "38": "Ladakh", "97": "Other Territory",
};

/** Upper-cases and strips spaces/dashes that OCR often introduces. */
export function normalizeGstin(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "");
}

export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = CHARSET.indexOf(first14[i]);
    if (value < 0) throw new Error(`Invalid GSTIN character: ${first14[i]}`);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36];
}

export type GstinCheck =
  | { valid: true; gstin: string; stateCode: string; state: string; pan: string }
  | { valid: false; gstin: string; reason: string };

export function validateGstin(raw: string): GstinCheck {
  const gstin = normalizeGstin(raw);
  if (gstin.length !== 15) {
    return { valid: false, gstin, reason: `has ${gstin.length} characters, needs 15` };
  }
  if (!GSTIN_FORMAT.test(gstin)) {
    return { valid: false, gstin, reason: "does not match the GSTIN format" };
  }
  const stateCode = gstin.slice(0, 2);
  const state = STATE_CODES[stateCode];
  if (!state) {
    return { valid: false, gstin, reason: `unknown state code ${stateCode}` };
  }
  const expected = gstinCheckChar(gstin.slice(0, 14));
  if (gstin[14] !== expected) {
    return { valid: false, gstin, reason: "check character is wrong (likely a misread or typo)" };
  }
  return { valid: true, gstin, stateCode, state, pan: gstin.slice(2, 12) };
}
