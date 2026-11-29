import { randomUUID } from "node:crypto";
import { readBill } from "@/agents/bill-reader";
import { errorRef, handle, HttpError, loadWorkspace, snapshot, workspaceId } from "@/lib/api";
import { todayIST } from "@/lib/business";
import { isValidIsoDate, normalizeBillDate } from "@/lib/dates";
import { duplicateSummary, findDuplicate } from "@/lib/dedupe";
import { isBusyError } from "@/lib/gemini";
import { entryFromBill } from "@/lib/ledger";
import { getStore } from "@/lib/store";

export const maxDuration = 60;

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
/** Vercel refuses request bodies above about 4.5 MB before this code runs. */
const MAX_BYTES = 4 * 1024 * 1024;
/** Photo bills a single (demo) workspace may hold; keeps one visitor from using up the AI quota. */
const MAX_PHOTO_BILLS = 25;

/**
 * Reads a bill photo and adds it to the ledger, unless the same bill is
 * already in the books (then it answers with duplicateOf and saves nothing).
 * ?save=false only reads it (used by the benchmark page).
 */
export async function POST(request: Request) {
  return handle(async () => {
    const id = workspaceId(request);
    const save = new URL(request.url).searchParams.get("save") !== "false";
    const form = await request.formData().catch(() => null);
    const file = form?.get("bill");
    if (!(file instanceof File)) throw new HttpError(400, "Send the bill photo as form field 'bill'.");
    if (!ACCEPTED.includes(file.type)) throw new HttpError(415, `Unsupported file type ${file.type || "unknown"}. Use a JPEG, PNG, WebP or HEIC photo.`);
    if (file.size > MAX_BYTES) throw new HttpError(413, "Photo is larger than 4 MB; the app shrinks photos automatically, so try again from the camera button.");

    const ws = await loadWorkspace(id);
    if (save && ws.entries.filter((e) => e.source === "photo").length >= MAX_PHOTO_BILLS) {
      throw new HttpError(429, `This demo workspace already has ${MAX_PHOTO_BILLS} photo bills. Tap Start over for a fresh one.`);
    }

    let read;
    try {
      read = await readBill(new Uint8Array(await file.arrayBuffer()), file.type);
    } catch (err) {
      const ref = errorRef();
      console.error(`[ref ${ref}] bill read failed`, err);
      if (isBusyError(err)) throw new HttpError(503, "The AI reader is busy right now. Please try again in a minute.");
      throw new HttpError(502, "Could not read this bill. Try a clearer, flatter photo.");
    }

    // The date checks use the real clock, never the demo's pinned date. The
    // variable (not an inline literal) keeps this compiling whether or not
    // EntryMeta declares `today` yet.
    const meta = { id: randomUUID(), source: "photo" as const, createdAt: new Date().toISOString(), model: read.model, latencyMs: read.latencyMs, today: todayIST() };
    const entry = entryFromBill(read.bill, read.checks, read.itcRisk, ws.business, meta);
    // Belt and braces: a date the ledger did not turn into ISO must never reach the books.
    if (entry.invoiceDate !== null && !isValidIsoDate(entry.invoiceDate)) {
      entry.invoiceDate = normalizeBillDate(entry.invoiceDate);
      if (!entry.invoiceDate) {
        entry.reviewReasons = [...entry.reviewReasons, "Bill date could not be read"];
        if (entry.status === "ok") entry.status = "needs_review";
      }
    }

    if (!save) return { read, entry, saved: false, duplicateOf: null };
    const dup = findDuplicate(entry, ws.entries);
    if (dup) return { read, entry, saved: false, duplicateOf: duplicateSummary(dup), ...(await snapshot(id)) };
    await getStore().addEntries(id, [entry]);
    return { read, entry, saved: true, duplicateOf: null, ...(await snapshot(id)) };
  });
}
