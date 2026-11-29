import type { BillExtraction } from "./bill-schema";
import type { Check } from "./checks";

/** Udyam activity. Traders are MSMEs only for priority-sector lending, not MSMED Act ch. V (s.15/16). */
export type UdyamActivity = "manufacturing" | "services" | "trading";

export interface Business {
  name: string;
  gstin: string;
  city: string;
  state: string;
  udyamCategory: "micro" | "small" | "medium";
  sector: string;
  /** Missing means covered (manufacturing or services), so older workspaces keep working. */
  activity?: UdyamActivity;
  /** True for the built-in demo business, whose data is synthetic. */
  sample: boolean;
}

export interface InjectionFinding {
  field: string;
  text: string;
  reason: string;
}

export interface LedgerEntry {
  id: string;
  kind: "purchase" | "sale";
  source: "photo" | "sample";
  documentType: BillExtraction["document_type"];
  partyName: string | null;
  partyGstin: string | null;
  invoiceNo: string | null;
  invoiceDate: string | null; // YYYY-MM-DD
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  total: number;
  checks: Check[];
  itcRisk: string | null;
  injection: InjectionFinding[];
  /**
   * needs_review entries are left out of filing until the owner clears them.
   * excluded entries were left out of the books by the owner (see isLive in business.ts).
   */
  status: "ok" | "needs_review" | "excluded";
  reviewReasons: string[];
  // MSME payment rule
  acceptedOn: string | null; // date goods/services were accepted; defaults to invoice date
  agreedCreditDays: number | null; // from a written agreement, if any
  counterpartyIsMSE: boolean; // for purchases: is the supplier a micro/small enterprise?
  paidOn: string | null;
  // provenance
  model?: string;
  latencyMs?: number;
  confidence?: number;
  createdAt: string;
}

export interface Gstr2bRecord {
  supplierGstin: string;
  supplierName: string | null;
  invoiceNo: string;
  invoiceDate: string; // YYYY-MM-DD
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  itcAvailable: boolean;
}

export interface Gstr2b {
  period: string; // YYYY-MM
  records: Gstr2bRecord[];
}

export type ActionType = "file_gstr3b" | "share_with_ca" | "send_payment_reminder";
export type ActionStatus = "pending" | "approved" | "rejected" | "executed";

export interface AgentAction {
  id: string;
  type: ActionType;
  title: string;
  payload: Record<string, unknown>;
  payloadHash: string;
  status: ActionStatus;
  proposedAt: string;
  decidedAt: string | null;
  executedAt: string | null;
  result: unknown;
}

export interface Workspace {
  id: string;
  business: Business;
  entries: LedgerEntry[];
  gstr2b: Gstr2b | null;
  actions: AgentAction[];
}
