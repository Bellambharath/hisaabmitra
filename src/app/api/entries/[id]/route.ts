import { z } from "zod";
import { applyExclude, handle, HttpError, loadWorkspace, REVIEWED, snapshot, workspaceId } from "@/lib/api";
import { workspaceToday } from "@/lib/business";
import { isValidIsoDate } from "@/lib/dates";
import { getStore } from "@/lib/store";
import type { LedgerEntry } from "@/lib/types";

const isoDate = z.string().refine(isValidIsoDate, "must be a real date written as YYYY-MM-DD");
const Patch = z.object({
  paidOn: isoDate.nullable().optional(),
  acceptedOn: isoDate.nullable().optional(),
  agreedCreditDays: z.number().int().min(0).max(365).nullable().optional(),
  counterpartyIsMSE: z.boolean().optional(),
  /** The owner looked at a flagged bill and confirms the figures are right. */
  markReviewed: z.literal(true).optional(),
  /** true: "Not a genuine bill: keep it out of my books". false: undo that. */
  exclude: z.boolean().optional(),
});

export async function PATCH(request: Request, ctx: RouteContext<"/api/entries/[id]">) {
  return handle(async () => {
    const wsId = workspaceId(request);
    const { id } = await ctx.params;
    const parsed = Patch.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, `Could not apply this change: ${parsed.error.issues.map((i) => `${i.path.join(".") || "body"} ${i.message}`).join("; ")}`);
    const ws = await loadWorkspace(wsId);
    const entry = ws.entries.find((e) => e.id === id);
    if (!entry) throw new HttpError(404, "Entry not found.");
    const { markReviewed, exclude, ...fields } = parsed.data;
    let updated: LedgerEntry = { ...entry, ...fields };
    if (exclude !== undefined) updated = applyExclude(updated, exclude, workspaceToday(ws));
    if (markReviewed) {
      if (updated.status === "excluded") throw new HttpError(400, "This bill is left out of your books. Undo that first, then mark it reviewed.");
      updated.status = "ok";
      updated.reviewReasons = updated.reviewReasons.map((r) => (r.startsWith(REVIEWED) ? r : `${REVIEWED}: ${r}`));
    }
    await getStore().updateEntry(wsId, updated);
    return snapshot(wsId);
  });
}
