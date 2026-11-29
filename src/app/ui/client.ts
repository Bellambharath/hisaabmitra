"use client";

import { useCallback, useEffect, useState } from "react";
import type { Workspace } from "@/lib/types";
import type { Analysis } from "@/lib/workspace";

export interface Snapshot {
  workspace: Workspace;
  analysis: Analysis;
  runtime?: { store: string; model: string };
}

/** What POST /api/bills returns (K3). `duplicateOf` is new; older servers omit it. */
export interface DuplicateOf {
  id: string;
  partyName: string | null;
  invoiceNo: string | null;
  invoiceDate: string | null;
  source: "photo" | "sample";
  status: Workspace["entries"][number]["status"];
}

const KEY = "hisaabmitra.workspace";

// Browser storage can be missing or throw (private windows, blocked site data).
// Every read and write goes through these, and the app still works without it.
let memoryId: string | null = null;

export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string | null) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // ignore: storage is a convenience only
  }
}

export function workspaceIdFromBrowser(): string {
  let id = storageGet(KEY) ?? memoryId;
  if (!id) {
    id = crypto.randomUUID();
    storageSet(KEY, id);
  }
  memoryId = id;
  return id;
}

/** Plain-language text for HTTP errors whose body isn't our JSON (e.g. a platform 413). */
function statusMessage(status: number): string {
  if (status === 413) return "Photo is larger than 4 MB. Try again from the camera button; the app shrinks camera photos automatically.";
  if (status === 429) return "Too many bills for this demo workspace. Tap Start over for a fresh one.";
  if (status === 503 || status === 504) return "The AI reader is busy right now. Please try again in a minute.";
  if (status >= 500) return "Something went wrong on our side. Please try again.";
  return `Request failed (${status})`;
}

export async function api<T = Snapshot>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("x-workspace-id", workspaceIdFromBrowser());
  if (init.body && typeof init.body === "string") headers.set("content-type", "application/json");
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new Error("Could not reach HisaabMitra. Check your internet connection and try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === "string" && json.error ? json.error : statusMessage(res.status));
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

  const open = useCallback(() => run(() => api("/api/workspace", { method: "POST" })), [run]);

  useEffect(() => {
    let live = true;
    api("/api/workspace", { method: "POST" })
      .then((s) => live && apply(s))
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [apply]);

  /** Starts a fresh copy of the demo books. The caller asks for confirmation first. */
  const reset = useCallback(() => {
    storageSet(KEY, null);
    memoryId = null;
    setSnap(null);
    open();
  }, [open]);

  return { snap, runtime, error, busy, run, reset, retry: open, setError };
}

export const inr = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: n % 1 ? 2 : 0 })}`;

export function download(filename: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking straight away can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
