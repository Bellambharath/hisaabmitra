import { planActions, staleActions, SUPERSEDED_REASON } from "@/lib/agent";
import { handle, loadWorkspace, snapshot, workspaceId } from "@/lib/api";
import { workspaceToday } from "@/lib/business";
import { getStore } from "@/lib/store";

/**
 * The agent looks at the books and proposes actions. Each one waits for the
 * owner. Pending filing proposals whose figures the books no longer support
 * are rejected as superseded (the new figures come as a fresh proposal).
 */
export async function POST(request: Request) {
  return handle(async () => {
    const id = workspaceId(request);
    const ws = await loadWorkspace(id);
    const today = workspaceToday(ws);
    const proposals = planActions(ws, today);
    const store = getStore();
    let superseded = 0;
    for (const actionId of staleActions(ws, today)) {
      try {
        await store.setActionStatus(id, actionId, "rejected", { superseded: true, reason: SUPERSEDED_REASON });
        superseded++;
      } catch (err) {
        // Decided by the owner in the meantime; leave it as they set it.
        console.warn(`could not supersede action ${actionId}`, err);
      }
    }
    await store.addActions(id, proposals);
    return { proposed: proposals.length, superseded, ...(await snapshot(id)) };
  });
}
