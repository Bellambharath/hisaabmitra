import { planActions } from "@/lib/agent";
import { handle, loadWorkspace, snapshot, workspaceId } from "@/lib/api";
import { getStore } from "@/lib/store";
import { todayIST } from "@/lib/workspace";

/** The agent looks at the books and proposes actions. Each one waits for the owner. */
export async function POST(request: Request) {
  return handle(async () => {
    const id = workspaceId(request);
    const ws = await loadWorkspace(id);
    const proposals = planActions(ws, todayIST());
    await getStore().addActions(id, proposals);
    return { proposed: proposals.length, ...(await snapshot(id)) };
  });
}
