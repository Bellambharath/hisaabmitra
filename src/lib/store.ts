import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assertTransition } from "./agent";
import type { ActionStatus, AgentAction, Business, Gstr2b, LedgerEntry, Workspace } from "./types";

export interface Store {
  getWorkspace(id: string): Promise<Workspace | null>;
  createWorkspace(id: string, business: Business): Promise<void>;
  addEntries(id: string, entries: LedgerEntry[]): Promise<void>;
  updateEntry(id: string, entry: LedgerEntry): Promise<void>;
  setGstr2b(id: string, gstr2b: Gstr2b): Promise<void>;
  addActions(id: string, actions: AgentAction[]): Promise<void>;
  setActionStatus(id: string, actionId: string, status: ActionStatus, result?: unknown): Promise<AgentAction>;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * createWorkspace found the workspace already there (two first loads raced).
 * Callers treat this as success: the other request is seeding it.
 */
export class WorkspaceExistsError extends Error {
  constructor() {
    super("workspace exists");
  }
}

/** Results are written on execute, and on reject (a superseded proposal records why). */
const keepsResult = (status: ActionStatus, result: unknown) => status === "executed" || (status === "rejected" && result !== undefined);

// ---------- In-memory store (tests and local runs without Supabase) ----------

const memory = new Map<string, Workspace>();

export class MemoryStore implements Store {
  async getWorkspace(id: string) {
    const ws = memory.get(id);
    return ws ? structuredClone(ws) : null;
  }
  async createWorkspace(id: string, business: Business) {
    if (memory.has(id)) throw new WorkspaceExistsError();
    memory.set(id, { id, business, entries: [], gstr2b: null, actions: [] });
  }
  private ws(id: string) {
    const ws = memory.get(id);
    if (!ws) throw new Error("workspace not found");
    return ws;
  }
  async addEntries(id: string, entries: LedgerEntry[]) {
    this.ws(id).entries.push(...structuredClone(entries));
  }
  async updateEntry(id: string, entry: LedgerEntry) {
    const ws = this.ws(id);
    const i = ws.entries.findIndex((e) => e.id === entry.id);
    if (i < 0) throw new Error("entry not found");
    ws.entries[i] = structuredClone(entry);
  }
  async setGstr2b(id: string, gstr2b: Gstr2b) {
    this.ws(id).gstr2b = structuredClone(gstr2b);
  }
  async addActions(id: string, actions: AgentAction[]) {
    for (const a of actions) if (a.status !== "pending") throw new Error("new actions must start as pending");
    this.ws(id).actions.push(...structuredClone(actions));
  }
  async setActionStatus(id: string, actionId: string, status: ActionStatus, result?: unknown) {
    const a = this.ws(id).actions.find((x) => x.id === actionId);
    if (!a) throw new Error("action not found");
    assertTransition(a.status, status);
    a.status = status;
    const now = new Date().toISOString();
    if (status === "executed") a.executedAt = now;
    else a.decidedAt = now;
    if (keepsResult(status, result)) a.result = result ?? null;
    return structuredClone(a);
  }
}

// ---------- Supabase store ----------
// Uses the project's publishable key from the server only. Row-level security
// limits every query to the workspace named in the x-workspace-id header.

type ActionRow = {
  id: string; type: AgentAction["type"]; title: string; payload: Record<string, unknown>; payload_hash: string;
  status: ActionStatus; proposed_at: string; decided_at: string | null; executed_at: string | null; result: unknown;
};
const fromRow = (r: ActionRow): AgentAction => ({
  id: r.id, type: r.type, title: r.title, payload: r.payload, payloadHash: r.payload_hash, status: r.status,
  proposedAt: r.proposed_at, decidedAt: r.decided_at, executedAt: r.executed_at, result: r.result,
});

export class SupabaseStore implements Store {
  constructor(private url: string, private key: string) {}

  private db(workspaceId: string): SupabaseClient {
    if (!UUID_RE.test(workspaceId)) throw new Error("bad workspace id");
    return createClient(this.url, this.key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "x-workspace-id": workspaceId } },
    });
  }

  async getWorkspace(id: string): Promise<Workspace | null> {
    const db = this.db(id);
    const [w, e, g, a] = await Promise.all([
      db.from("workspaces").select("id,business").eq("id", id).maybeSingle(),
      db.from("entries").select("data").eq("workspace_id", id).order("created_at"),
      db.from("gstr2b").select("period,records").eq("workspace_id", id).maybeSingle(),
      db.from("actions").select("*").eq("workspace_id", id).order("proposed_at"),
    ]);
    for (const r of [w, e, g, a]) if (r.error) throw new Error(r.error.message);
    if (!w.data) return null;
    return {
      id,
      business: w.data.business as Business,
      entries: (e.data ?? []).map((r) => r.data as LedgerEntry),
      gstr2b: g.data ? { period: g.data.period, records: g.data.records } : null,
      actions: ((a.data ?? []) as ActionRow[]).map(fromRow),
    };
  }

  async createWorkspace(id: string, business: Business) {
    const { error } = await this.db(id).from("workspaces").insert({ id, business });
    if (error?.code === "23505") throw new WorkspaceExistsError(); // unique violation: a parallel first load created it
    if (error) throw new Error(error.message);
  }

  async addEntries(id: string, entries: LedgerEntry[]) {
    if (!entries.length) return;
    const { error } = await this.db(id).from("entries").insert(entries.map((e) => ({ id: e.id, workspace_id: id, data: e })));
    if (error) throw new Error(error.message);
  }

  async updateEntry(id: string, entry: LedgerEntry) {
    const { error } = await this.db(id).from("entries").update({ data: entry, updated_at: new Date().toISOString() }).eq("id", entry.id).eq("workspace_id", id);
    if (error) throw new Error(error.message);
  }

  async setGstr2b(id: string, gstr2b: Gstr2b) {
    const { error } = await this.db(id).from("gstr2b").upsert({ workspace_id: id, period: gstr2b.period, records: gstr2b.records, uploaded_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  }

  async addActions(id: string, actions: AgentAction[]) {
    if (!actions.length) return;
    const { error } = await this.db(id).from("actions").insert(actions.map((a) => ({
      id: a.id, workspace_id: id, type: a.type, title: a.title, payload: a.payload, payload_hash: a.payloadHash, proposed_at: a.proposedAt,
    })));
    if (error) throw new Error(error.message);
  }

  async setActionStatus(id: string, actionId: string, status: ActionStatus, result?: unknown) {
    const db = this.db(id);
    const current = await db.from("actions").select("status").eq("id", actionId).eq("workspace_id", id).maybeSingle();
    if (current.error) throw new Error(current.error.message);
    if (!current.data) throw new Error("action not found");
    assertTransition(current.data.status as ActionStatus, status);
    const patch: Record<string, unknown> = { status };
    if (keepsResult(status, result)) patch.result = result ?? null;
    const { data, error } = await db.from("actions").update(patch).eq("id", actionId).eq("workspace_id", id).eq("status", current.data.status).select("*").single();
    if (error) throw new Error(error.message);
    return fromRow(data as ActionRow);
  }
}

let store: Store | null = null;
export function getStore(): Store {
  if (store) return store;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  store = url && key ? new SupabaseStore(url, key) : new MemoryStore();
  return store;
}
export const storeKind = () => (process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY ? "supabase" : "memory");
