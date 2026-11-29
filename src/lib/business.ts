import type { Business, LedgerEntry, Workspace } from "./types";

// Business-level rules shared by the ledger, the planner and the routes.

/** The fixed date the sample business runs on, so the demo month never drifts. */
export const DEMO_DATE = "2026-11-29";

/** Today's date in India (IST, UTC+5:30) as YYYY-MM-DD. */
export const todayIST = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The date a workspace's books are read at: the pinned demo date for the sample business, else today in IST. */
export const workspaceToday = (ws: Pick<Workspace, "business">) => (ws.business.sample ? DEMO_DATE : todayIST());

/**
 * Is the owner a micro or small enterprise for the MSMED Act payment rule
 * (s.15/16)? Medium enterprises are not, and traders are MSMEs only for
 * priority-sector lending (RBI/2021-22/67), so they are not covered either.
 * A missing activity counts as covered.
 */
export const ownerIsMse = (b: Pick<Business, "udyamCategory" | "activity">) => b.udyamCategory !== "medium" && b.activity !== "trading";

/** Entries the owner left out of the books ("excluded") count nowhere except the CA pack. */
export const isLive = (e: Pick<LedgerEntry, "status">) => e.status !== "excluded";
