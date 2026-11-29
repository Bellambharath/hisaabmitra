import { randomBytes } from "node:crypto";
import { workspaceToday } from "./business";
import { fmtDate } from "./dates";
import { getStore, UUID_RE } from "./store";
import { analyze } from "./workspace";
import type { LedgerEntry, Workspace } from "./types";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function workspaceId(request: Request): string {
  const id = request.headers.get("x-workspace-id") ?? "";
  if (!UUID_RE.test(id)) throw new HttpError(400, "Missing or invalid x-workspace-id header.");
  return id;
}

export async function loadWorkspace(id: string): Promise<Workspace> {
  const ws = await getStore().getWorkspace(id);
  if (!ws) throw new HttpError(404, "Workspace not found.");
  return ws;
}

/** The workspace plus every derived figure, read at the workspace's own date (pinned for the demo business). */
export async function snapshot(id: string) {
  const ws = await loadWorkspace(id);
  return { workspace: ws, analysis: analyze(ws, workspaceToday(ws)) };
}

/** Short reference shown to the user for an unexpected error, and logged with the details. */
export const errorRef = () => randomBytes(3).toString("hex").toUpperCase();

/**
 * Runs a route body. HttpErrors carry a message written for the owner and pass
 * through; anything else is logged with a reference and answered with a plain
 * message, so database, model or stack details never reach the browser.
 */
export async function handle(fn: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await fn());
  } catch (err) {
    if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
    const ref = errorRef();
    console.error(`[ref ${ref}]`, err);
    return Response.json({ error: `Something went wrong (ref ${ref})` }, { status: 500 });
  }
}

export const REVIEWED = "Reviewed by owner";
const LEFT_OUT = "Left out";

/** Leaves an entry out of the books, or brings it back with the status its review reasons call for. */
export function applyExclude(entry: LedgerEntry, exclude: boolean, today: string): LedgerEntry {
  if (exclude) {
    if (entry.status === "excluded") return entry;
    return { ...entry, status: "excluded", reviewReasons: [...entry.reviewReasons, `${LEFT_OUT} of books by owner on ${fmtDate(today)}`] };
  }
  if (entry.status !== "excluded") return entry;
  const reviewReasons = entry.reviewReasons.filter((r) => !r.startsWith(LEFT_OUT));
  const open = reviewReasons.some((r) => !r.startsWith(REVIEWED));
  return { ...entry, status: open ? "needs_review" : "ok", reviewReasons };
}
