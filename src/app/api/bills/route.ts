import { randomUUID } from "node:crypto";
import { readBill } from "@/agents/bill-reader";
import { handle, HttpError, loadWorkspace, snapshot, workspaceId } from "@/lib/api";
import { entryFromBill } from "@/lib/ledger";
import { getStore } from "@/lib/store";

export const maxDuration = 60;

const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * Reads a bill photo and adds it to the ledger.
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
    if (file.size > MAX_BYTES) throw new HttpError(413, "Photo is larger than 8 MB.");

    const ws = await loadWorkspace(id);
    let read;
    try {
      read = await readBill(new Uint8Array(await file.arrayBuffer()), file.type);
    } catch (err) {
      throw new HttpError(502, `Could not read this bill: ${err instanceof Error ? err.message : String(err)}`);
    }
    const entry = entryFromBill(read.bill, read.checks, read.itcRisk, ws.business, {
      id: randomUUID(), source: "photo", createdAt: new Date().toISOString(), model: read.model, latencyMs: read.latencyMs,
    });
    if (save) await getStore().addEntries(id, [entry]);
    return { read, entry, saved: save, ...(save ? await snapshot(id) : {}) };
  });
}
