import { getStore, UUID_RE } from "./store";
import { analyze } from "./workspace";
import type { Workspace } from "./types";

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

export async function snapshot(id: string) {
  const ws = await loadWorkspace(id);
  return { workspace: ws, analysis: analyze(ws) };
}

export async function handle(fn: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await fn());
  } catch (err) {
    if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
    console.error(err);
    return Response.json({ error: err instanceof Error ? err.message : "Unexpected error" }, { status: 500 });
  }
}
