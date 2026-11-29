import { z } from "zod";
import { ApprovalError, executeAction } from "@/lib/agent";
import { handle, HttpError, loadWorkspace, snapshot, workspaceId } from "@/lib/api";
import { getStore } from "@/lib/store";

const Body = z.object({ decision: z.enum(["approve", "reject", "run"]) });

/**
 * The owner's decision on a proposed action. "approve" / "reject" come only
 * from the owner's tap in the app; "run" executes an approved action.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/actions/[id]">) {
  return handle(async () => {
    const wsId = workspaceId(request);
    const { id } = await ctx.params;
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new HttpError(400, "decision must be approve, reject or run");
    const store = getStore();

    if (body.data.decision !== "run") {
      try {
        await store.setActionStatus(wsId, id, body.data.decision === "approve" ? "approved" : "rejected");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (/^action not found/.test(msg)) throw new HttpError(404, "Action not found.");
        if (/^action status cannot go/.test(msg)) throw new HttpError(409, "This action was already decided. Refresh to see its current state.");
        console.error(`action ${id}: status change failed`, err); // details stay in the server log
        throw new HttpError(409, "Could not change this action. Refresh and try again.");
      }
      return snapshot(wsId);
    }

    const ws = await loadWorkspace(wsId);
    const action = ws.actions.find((a) => a.id === id);
    if (!action) throw new HttpError(404, "Action not found.");
    let result;
    try {
      result = executeAction(action, ws);
    } catch (err) {
      if (err instanceof ApprovalError) throw new HttpError(403, err.message);
      throw err;
    }
    await store.setActionStatus(wsId, id, "executed", result);
    return { result, ...(await snapshot(wsId)) };
  });
}
