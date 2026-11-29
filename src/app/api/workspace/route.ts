import { handle, snapshot, workspaceId } from "@/lib/api";
import { DEMO_DATE } from "@/lib/business";
import { backend } from "@/lib/gemini";
import { getStore, storeKind, WorkspaceExistsError } from "@/lib/store";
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
    if (!(await store.getWorkspace(id))) {
      try {
        await seedWorkspace(store, id, DEMO_DATE);
      } catch (err) {
        // Two first loads raced: the other request created (and is seeding) it.
        if (!(err instanceof WorkspaceExistsError)) throw err;
      }
    }
    return { ...(await snapshot(id)), runtime: { store: storeKind(), model: backend() } };
  });
}
