import { z } from "zod";
import { handle, HttpError, loadWorkspace, snapshot, workspaceId } from "@/lib/api";
import { getStore } from "@/lib/store";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Patch = z.object({
  paidOn: isoDate.nullable().optional(),
  acceptedOn: isoDate.nullable().optional(),
  agreedCreditDays: z.number().int().min(0).max(365).nullable().optional(),
  counterpartyIsMSE: z.boolean().optional(),
  /** The owner looked at a flagged bill and confirms the figures are right. */
  markReviewed: z.literal(true).optional(),
});

export async function PATCH(request: Request, ctx: RouteContext<"/api/entries/[id]">) {
  return handle(async () => {
    const wsId = workspaceId(request);
    const { id } = await ctx.params;
    const parsed = Patch.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, parsed.error.message);
    const ws = await loadWorkspace(wsId);
    const entry = ws.entries.find((e) => e.id === id);
    if (!entry) throw new HttpError(404, "Entry not found.");
    const { markReviewed, ...fields } = parsed.data;
    const updated = { ...entry, ...fields };
    if (markReviewed) {
      updated.status = "ok";
      updated.reviewReasons = [...entry.reviewReasons.map((r) => `Reviewed by owner: ${r}`)];
    }
    await getStore().updateEntry(wsId, updated);
    return snapshot(wsId);
  });
}
