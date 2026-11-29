import { handle, snapshot, workspaceId } from "@/lib/api";
import { backend } from "@/lib/gemini";
import { getStore, storeKind } from "@/lib/store";
import { seedWorkspace } from "@/lib/workspace";

/** Current workspace with all derived figures (GST check, payment tracker). */
export async function GET(request: Request) {
  return handle(async () => ({ ...(await snapshot(workspaceId(request))), runtime: { store: storeKind(), model: backend() } }));
}

/** Creates the workspace with the synthetic demo business if it doesn't exist yet. */
export async function POST(request: Request) {
  return handle(async () => {
    const id = workspaceId(request);
    const store = getStore();
    if (!(await store.getWorkspace(id))) await seedWorkspace(store, id);
    return { ...(await snapshot(id)), runtime: { store: storeKind(), model: backend() } };
  });
}
