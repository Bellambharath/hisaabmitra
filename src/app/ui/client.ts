"use client";

import { useCallback, useEffect, useState } from "react";
import type { Workspace } from "@/lib/types";
import type { Analysis } from "@/lib/workspace";

export interface Snapshot {
  workspace: Workspace;
  analysis: Analysis;
  runtime?: { store: string; model: string };
}

const KEY = "hisaabmitra.workspace";

export function workspaceIdFromBrowser(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

export async function api<T = Snapshot>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("x-workspace-id", workspaceIdFromBrowser());
  if (init.body && typeof init.body === "string") headers.set("content-type", "application/json");
  const res = await fetch(path, { ...init, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

export function useWorkspace() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [runtime, setRuntime] = useState<Snapshot["runtime"]>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((s: Partial<Snapshot>) => {
    if (s.workspace && s.analysis) setSnap({ workspace: s.workspace, analysis: s.analysis });
    if (s.runtime) setRuntime(s.runtime);
  }, []);

  const run = useCallback(async <T extends Partial<Snapshot>>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      apply(r);
      return r;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  }, [apply]);

  useEffect(() => {
    let live = true;
    api("/api/workspace", { method: "POST" })
      .then((s) => live && apply(s))
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [apply]);

  const reset = useCallback(() => {
    localStorage.removeItem(KEY);
    setSnap(null);
    run(() => api("/api/workspace", { method: "POST" }));
  }, [run]);

  return { snap, runtime, error, busy, run, reset, setError };
}

export const inr = (n: number | null | undefined) =>
  n == null ? "—" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: n % 1 ? 2 : 0 })}`;

export function download(filename: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
